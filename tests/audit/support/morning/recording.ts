import { expect, type Browser, type Page, type Request } from '@playwright/test';

import {
  hasExpectedRsc,
  operationIds,
  planReplay,
  shapeOf,
  unexplainedIds,
  type RecordedRequest,
  type ReplayPlan,
  type StepId,
} from '../../../../lib/testing/load/replay-plan';
import {
  answerFacts,
  expectedClock,
  NO_FACTS,
  wrongAnswer,
  type AnswerFacts,
} from '../../../../lib/testing/load/own-answer';
import { requireEnv } from '../../../golden/support/env';
import { confirmed } from '../../../golden/support/steps/shared';
import { openPage } from '../../../golden/support/streamed-content';
import { clockStateTarget } from '../../../golden/support/browser-observation';
import { fieldWorkPackReady } from '../lab-journeys';
import { clockSheetAction, openClockSheet, settleLiveShell } from '../performance-steps';
import { answerText } from './answers';
import { logInstant } from './pace';
import type { Person } from './people';

// One real browser opens the app, clocks in and opens the day's job. Its requests become the plan
// every other person's replay follows.

/** Files of the build: a content network serves them in production, not the app or the database. */
const STATIC_TYPES = new Set(['script', 'stylesheet', 'font', 'image', 'media', 'manifest']);
const isStatic = (request: Request, url: URL): boolean =>
  STATIC_TYPES.has(request.resourceType()) || url.pathname.startsWith('/_next/static/');

/** The connection owns these; the replay's own connection sets them. */
const CONNECTION_HEADERS = new Set(['host', 'connection', 'content-length', 'cookie', 'accept-encoding']);

const QUIET_MS = 2_000;

type Tracked = Omit<RecordedRequest, 'headers' | 'endedAt'> & { request: Request; endedAt: number | null };

export type Recording = {
  plan: ReplayPlan;
  /** When the page had come to rest; what the recorder itself asks afterwards is no part of the journey. */
  endedAt: string;
  /** What each answer held of the person, in the plan's order. */
  facts: AnswerFacts[];
  /** Answers the browser kept nothing of, and what judges their replay instead. */
  lostAnswers: string[];
  /** Cookies the page set for itself, which its later requests carry. */
  pageCookies: [string, string][];
  /** Requests whose `_rsc` value the replay cannot recompute; the server would redirect them. */
  unknownRsc: string[];
};

export async function recordJourney(input: {
  browser: Browser;
  origin: string;
  person: Person;
  organizationId: string;
}): Promise<Recording> {
  const { browser, origin, person, organizationId } = input;
  const gateway = new URL(requireEnv('NEXT_PUBLIC_SUPABASE_URL')).origin;
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width: 390, height: 844 },
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    serviceWorkers: 'block',
  });
  try {
    await context.addCookies([...person.cookies].map(([name, value]) => ({ name, value, url: origin })));
    const page = await openPage(context);
    const tracked: Tracked[] = [];
    let step: StepId = 'open';
    let lastActivity = Date.now();
    let openedAt: number | null = null;
    let readyAt: number | null = null;
    const find = (request: Request): Tracked | undefined =>
      tracked.find((entry) => entry.request === request);

    page.on('request', (request) => {
      const url = new URL(request.url());
      if (![origin, gateway].includes(url.origin) || isStatic(request, url)) return;
      lastActivity = Date.now();
      const path = `${url.pathname}${url.search}`;
      tracked.push({
        request,
        step,
        shape: shapeOf(request.method(), path),
        method: request.method(),
        target: url.origin === origin ? 'app' : 'gateway',
        path,
        // eslint-disable-next-line playwright-spec/no-transport-internals -- the replay sends the same request again, body included
        body: request.postData(),
        status: null,
        startedAt: lastActivity,
        respondedAt: null,
        endedAt: null,
      });
    });
    page.on('response', (response) => {
      const entry = find(response.request());
      if (!entry) return;
      entry.respondedAt = Date.now();
      entry.status = response.status();
    });
    const ended = (request: Request): void => {
      const entry = find(request);
      if (!entry) return;
      lastActivity = Date.now();
      entry.endedAt = lastActivity;
    };
    page.on('requestfinished', ended);
    page.on('requestfailed', ended);
    // Held back until the page rests, so what it reads again on the confirmation is told apart from
    // what it reads anyway: under load the two overlap, and a person's page waits for neither.
    let release = (): void => undefined;
    const released = new Promise<void>((done) => {
      release = done;
    });
    await page.routeWebSocket(
      (url) => url.pathname.includes('/realtime/'),
      async (socket) => {
        openedAt ??= Date.now();
        await released;
        socket.connectToServer();
      },
    );
    page.on('websocket', (socket) => {
      if (!socket.url().includes('/realtime/')) return;
      socket.on('framereceived', ({ payload }) => {
        const text = payload.toString();
        if (text.includes('system') && text.includes('postgres_changes') && text.includes('Subscribed to'))
          readyAt ??= Date.now();
      });
    });
    const resting = async (): Promise<void> => {
      await expect
        .poll(
          () => tracked.every((entry) => entry.endedAt !== null) && Date.now() - lastActivity >= QUIET_MS,
          // eslint-disable-next-line playwright-spec/bounded-timeout -- the wait's length is a result of the measurement, or a restart of the whole stack
          { message: 'The recorded page never went quiet', timeout: 30_000 },
        )
        .toBe(true);
    };
    const quiet = async (): Promise<void> => {
      await settleLiveShell(page);
      await resting();
    };

    const stepStartedAt: Record<StepId, number> = { open: Date.now(), 'clock-in': 0, job: 0 };
    await page.goto('/dashboard');
    const today = confirmed(page.locator(`[data-row-id="${person.jobIds[0]}"]`)).filter({ visible: true });
    await clockStateTarget(page, 'out').locator.waitFor();
    await page.locator('button[title="Zeiterfassung starten"]:enabled').waitFor();
    const buttonAt = Date.now();
    await expect(today).toBeVisible();
    await resting();
    release();
    await quiet();

    await openClockSheet(page, false);
    step = 'clock-in';
    stepStartedAt['clock-in'] = Date.now();
    await clockSheetAction(page, 'Arbeit starten').click();
    await expect(clockStateTarget(page, 'in').locator).toBeVisible();
    await quiet();
    await clockSheetClosed(page);

    step = 'job';
    stepStartedAt.job = Date.now();
    await today.click();
    await expect(fieldWorkPackReady(page)).toBeVisible();
    await quiet();

    const journeyEndedAt = logInstant();
    if (openedAt === null) throw new Error('The page opened no live channel.');
    if (readyAt === null) throw new Error("The page's live channel was never confirmed.");
    const requests: RecordedRequest[] = [];
    const known = [person.userId, person.recordId, organizationId, ...person.jobIds, ...person.jobNumbers];
    const unexplained: string[] = [];
    const facts: AnswerFacts[] = [];
    const lostAnswers: string[] = [];
    for (const { request, endedAt, ...entry } of tracked) {
      if (endedAt === null) throw new Error(`${entry.shape} never ended.`);
      const headers = Object.fromEntries(
        Object.entries(await request.allHeaders()).filter(
          ([name]) => !name.startsWith(':') && !CONNECTION_HEADERS.has(name),
        ),
      );
      const texts = [entry.path, entry.body ?? '', ...Object.values(headers)].map(decodeURIComponentSafely);
      const ids = unexplainedIds(texts.join(' '), [...known, ...operationIds(entry.body ?? '')]);
      if (ids.length) unexplained.push(`${entry.shape}: ${ids.length} unknown ids`);
      if (entry.path.startsWith('/auth/')) unexplained.push(`${entry.shape}: the page spoke to Auth itself`);
      const { text: answer, lost } = await answerText(context, request, { ...entry, headers });
      if (lost) lostAnswers.push(lost);
      // The server does the work of a read the page dropped before its answer, and answers the replay.
      requests.push({ ...entry, status: entry.status ?? (lost ? 200 : null), headers, endedAt });
      const own = answer === null ? NO_FACTS : answerFacts(answer, person);
      facts.push(own);
      if (answer === null) continue;
      const wrong = wrongAnswer(
        {
          ...entry,
          action: 'next-action' in headers,
          clockedIn: expectedClock(entry.step, own.clockedIn, entry.step === 'open' ? 'before' : 'after'),
        },
        answer,
        person,
        own,
      );
      if (wrong) unexplained.push(`${entry.shape}: ${wrong}`);
    }
    if (unexplained.length)
      throw new Error(`The replay cannot send this for others: ${unexplained.join('; ')}`);
    const cookies = await context.cookies(origin);
    person.cookies.clear();
    for (const cookie of cookies) person.cookies.set(cookie.name, cookie.value);
    return {
      plan: planReplay({ requests, stepStartedAt, channel: { openedAt, readyAt }, buttonAt }),
      endedAt: journeyEndedAt,
      facts,
      lostAnswers,
      pageCookies: cookies
        .filter((cookie) => !/^sb-|^current_org_id$/.test(cookie.name))
        .map((cookie) => [cookie.name, cookie.value]),
      unknownRsc: requests
        .filter((entry) => !hasExpectedRsc(entry.path, entry.headers))
        .map((entry) => entry.shape),
    };
  } finally {
    await context.close();
  }
}

function decodeURIComponentSafely(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** The clock sheet covers the day's jobs until it closes after a clock-in. */
async function clockSheetClosed(page: Page): Promise<void> {
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
