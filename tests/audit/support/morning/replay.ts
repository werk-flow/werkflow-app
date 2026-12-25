import { Agent, request as send } from 'node:http';

import {
  personalRequest,
  STEPS,
  type Cause,
  type RecordedRequest,
  type ReplayPlan,
  type StepId,
  type Trigger,
} from '../../../../lib/testing/load/replay-plan';
import { expectedClock, NO_FACTS, ownFailure, wrongAnswer } from '../../../../lib/testing/load/own-answer';
import { requireEnv } from '../../../golden/support/env';
import { openLiveChannel, type LiveChannel } from './live-channel';
import { pace } from './pace';
import type { Recording } from './recording';
import { accessToken, type CookieJar, type Person } from './people';

// Sends the recorded journey as another person: own session, own ids, and each request when the
// thing it waited for in the browser has arrived for this person.

/** The pause of a person between two steps, once the page stands still. */
const THINK_MS = 2_000;
/** Longer than the app's own 30 s limit per backend request, so its answer is counted, not ours. */
const REQUEST_LIMIT_MS = 90_000;

export type Outcome = {
  shape: string;
  step: StepId;
  /** From sending to the last byte. */
  ms: number;
  /** From the start of the person's step to the last byte. */
  sinceStepMs: number;
  status: number | null;
  /** Null for the answer the browser got; else the status or the transport's error. */
  failure: string | null;
  /** The answer came as usual and is not this person's: the replay's fault, not the load's. */
  wrong: boolean;
  bytes: number;
};

export type Journey = {
  outcomes: Outcome[];
  /** From the start of a step until its last request ended. */
  stepMs: Record<StepId, number>;
  channelReadyMs: number | null;
  startedAt: number;
};

type Answer = { status: number | null; error: string | null; body: string; bytes: number };

function keepCookies(jar: CookieJar, lines: readonly string[]): void {
  for (const line of lines) {
    const [pair = '', ...attributes] = line.split(';');
    const at = pair.indexOf('=');
    const name = pair.slice(0, at).trim();
    const gone = attributes.some((attribute) => /^\s*max-age=0\s*$/i.test(attribute));
    if (gone) jar.delete(name);
    else jar.set(name, pair.slice(at + 1).trim());
  }
}

function sendRequest(input: {
  agent: Agent;
  origin: string;
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string | null;
  jar: CookieJar | null;
  onHead: () => void;
}): Promise<Answer> {
  return new Promise((done) => {
    let bytes = 0;
    const parts: Buffer[] = [];
    let status: number | null = null;
    const finish = (error: string | null): void =>
      done({ status, error, bytes, body: Buffer.concat(parts).toString('utf8') });
    const call = send(
      `${input.origin}${input.path}`,
      // eslint-disable-next-line playwright-spec/bounded-timeout -- the wait's length is a result of the measurement, or a restart of the whole stack
      { agent: input.agent, method: input.method, headers: input.headers, timeout: REQUEST_LIMIT_MS },
      (response) => {
        status = response.statusCode ?? null;
        if (input.jar) keepCookies(input.jar, response.headers['set-cookie'] ?? []);
        input.onHead();
        response.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          parts.push(chunk);
        });
        response.on('end', () => finish(null));
        response.on('error', (error) => finish(error.message));
      },
    );
    call.on('timeout', () => call.destroy(new Error('timeout')));
    call.on('error', (error) => finish(error.message));
    call.end(input.body ?? undefined);
  });
}

/** A signal several requests wait for; it happens once. */
function signal(): { happened: Promise<void>; happen: () => void } {
  let happen = (): void => {};
  const happened = new Promise<void>((done) => {
    happen = done;
  });
  return { happened, happen };
}

/** A failed answer of the clock's own action still arrives with status 200. */
function failureOf(request: RecordedRequest, answer: Answer): string | null {
  if (answer.error) return answer.error;
  if (answer.status !== request.status) return `status ${answer.status}`;
  if (request.step === 'clock-in' && request.headers['next-action']) {
    const refused = /"success":false,"error":"([a-z_]+)"/.exec(answer.body)?.[1];
    if (refused) return refused;
  }
  return request.shape.startsWith('GET /api/') ? ownFailure(answer.body) : null;
}

export async function replayJourney(input: {
  recording: Recording;
  from: Person;
  to: Person;
  organizationId: string;
  /** Each request goes to the next one, as a hosted app spreads them. */
  nextOrigin: () => string;
}): Promise<Journey> {
  const { recording, from, to, organizationId, nextOrigin } = input;
  const plan: ReplayPlan = recording.plan;
  const agent = new Agent({ keepAlive: true });
  const gateway = new URL(requireEnv('NEXT_PUBLIC_SUPABASE_URL')).origin;
  for (const [name, value] of recording.pageCookies) to.cookies.set(name, value);
  const heads = plan.requests.map(signal);
  const ends = plan.requests.map(signal);
  const steps = { open: signal(), 'clock-in': signal(), job: signal() } satisfies Record<StepId, unknown>;
  const channelReady = signal();
  const cause = (step: StepId, trigger: Cause): Promise<void> | undefined => {
    if (trigger.kind === 'step') return steps[step].happened;
    if (trigger.kind === 'ready') return channelReady.happened;
    return (trigger.kind === 'head' ? heads : ends)[trigger.request]?.happened;
  };
  const whenDue = async (step: StepId, trigger: Trigger): Promise<void> => {
    await cause(step, trigger.cause);
    await pace(trigger.gapMs);
  };

  const stepStart: Record<StepId, number> = { open: 0, 'clock-in': 0, job: 0 };
  const stepMs: Record<StepId, number> = { open: 0, 'clock-in': 0, job: 0 };
  const opened: { channel: LiveChannel | null } = { channel: null };
  const joining = whenDue('open', plan.channel).then(async () => {
    opened.channel = openLiveChannel(await accessToken(to.cookies), organizationId);
    const ready = await opened.channel.ready;
    channelReady.happen();
    return ready;
  });

  let clockInDone = false;
  const sending = plan.requests.map(async (request, index): Promise<Outcome> => {
    await whenDue(request.step, request.trigger);
    const own = personalRequest(request, from, to, crypto.randomUUID());
    const app = request.target === 'app';
    const origin = app ? nextOrigin() : gateway;
    const headers: Record<string, string> = { ...own.headers, 'accept-encoding': 'identity' };
    if (app) {
      headers.cookie = [...to.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
      if (headers.origin) headers.origin = origin;
      if (headers.referer) headers.referer = `${origin}${new URL(headers.referer).pathname}`;
    } else if (headers.authorization) {
      headers.authorization = `Bearer ${await accessToken(to.cookies)}`;
    }
    if (own.body !== null) headers['content-length'] = String(Buffer.byteLength(own.body));
    const action = 'next-action' in request.headers;
    const facts = recording.facts[index] ?? NO_FACTS;
    const clockedIn = expectedClock(request.step, facts.clockedIn, clockInDone);
    const sentAt = Date.now();
    const answer = await sendRequest({
      agent,
      origin,
      method: request.method,
      path: own.path,
      headers,
      body: own.body,
      jar: app ? to.cookies : null,
      onHead: () => heads[index]?.happen(),
    });
    const failed = failureOf(request, answer);
    const unlike = failed
      ? null
      : wrongAnswer({ ...request, path: own.path, action, clockedIn }, answer.body, to, facts);
    if (action && request.step === 'clock-in' && !failed && !unlike) clockInDone = true;
    // A request without an answer still ends: what waited for it goes on, as the page does.
    heads[index]?.happen();
    ends[index]?.happen();
    const endedAt = Date.now();
    return {
      shape: request.shape,
      step: request.step,
      ms: endedAt - sentAt,
      sinceStepMs: endedAt - stepStart[request.step],
      status: answer.status,
      failure: failed ?? unlike,
      wrong: unlike !== null && ownFailure(answer.body) === null,
      bytes: answer.bytes,
    };
  });

  // A request of a later step may fail before its step waits for it; the wait below still sees it.
  void Promise.allSettled([joining, ...sending]);

  const startedAt = Date.now();
  for (const step of STEPS) {
    if (step !== 'open') await pace(THINK_MS);
    stepStart[step] = Date.now();
    steps[step].happen();
    await Promise.all(sending.filter((_, index) => plan.requests[index]?.step === step));
    if (step === 'open') await joining;
    stepMs[step] = Math.max(
      0,
      ...(await Promise.all(sending.filter((_, index) => plan.requests[index]?.step === step))).map(
        (outcome) => outcome.sinceStepMs,
      ),
    );
  }
  const channelReadyMs = await joining;
  const outcomes = await Promise.all(sending);
  await opened.channel?.close();
  agent.destroy();
  return { outcomes, stepMs, channelReadyMs, startedAt };
}
