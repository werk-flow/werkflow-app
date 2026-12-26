import { createHash } from 'node:crypto';

// The pure half of the morning clock-in measurement (tests/audit/load/morning-clock-in.spec.ts,
// werk-flow/werkflow-planning#1225): who arrives when, which recorded event a request waited for,
// how a recorded request becomes another person's, and what the durations say.

/** What a field worker does: opens the app, clocks in, opens the day's first job. */
export type StepId = 'open' | 'clock-in' | 'job';

/** One request of the recorded browser journey; times are milliseconds on the recording's clock. */
export type RecordedRequest = {
  step: StepId;
  /** The method and the path with every id replaced, for comparing and reporting. */
  shape: string;
  method: string;
  /** The app's path with its query, or the Supabase gateway's. */
  target: 'app' | 'gateway';
  path: string;
  headers: Record<string, string>;
  body: string | null;
  status: number | null;
  startedAt: number;
  /** The response headers arrived; null when the request ended without them. */
  respondedAt: number | null;
  endedAt: number;
};

/** The live channel of the page, which reads again once it is ready. */
type RecordedChannel = { openedAt: number; readyAt: number };

/** The reads the clock button waits for: the page itself, then the person's clock state. */
const CLOCK_READS = new Set(['GET /dashboard', 'GET /api/time-tracking-state?kind=clock']);

/** What a request waited for. */
type Cause =
  | { kind: 'step' }
  | { kind: 'ready' }
  | { kind: 'head'; request: number }
  | { kind: 'end'; request: number };

export type Trigger = { cause: Cause; gapMs: number };

/**
 * The last thing that happened in the step before `startedAt`, and the time since. A page asks for
 * the next thing when something arrived, so under load the replay waits for the same arrival.
 */
function triggerOf(
  startedAt: number,
  step: StepId,
  stepStartedAt: number,
  requests: readonly RecordedRequest[],
  readyAt: number | null,
): Trigger {
  let at = stepStartedAt;
  let cause: Cause = { kind: 'step' };
  const consider = (candidate: number | null, next: Cause): void => {
    if (candidate === null || candidate > startedAt || candidate < at) return;
    at = candidate;
    cause = next;
  };
  for (const [request, other] of requests.entries()) {
    // A request cannot wait for one that started with it or after it: two would wait for each other.
    if (other.step !== step || other.startedAt >= startedAt) continue;
    consider(other.respondedAt, { kind: 'head', request });
    consider(other.endedAt, { kind: 'end', request });
  }
  consider(readyAt, { kind: 'ready' });
  return { cause, gapMs: startedAt - at };
}

export type ReplayPlan = {
  /** `catchUp`: what the page reads again each time its live channel is confirmed or lost. */
  requests: (RecordedRequest & { trigger: Trigger; catchUp: boolean })[];
  channel: Trigger;
  /** The clock button can be tapped. */
  clockButton: Trigger;
};

/** Whether a request goes back to the channel's confirmation, itself or through what it waited for. */
function isCatchUp(triggers: readonly Trigger[], index: number): boolean {
  const cause = triggers[index]?.cause;
  if (!cause || cause.kind === 'step') return false;
  return cause.kind === 'ready' || isCatchUp(triggers, cause.request);
}

export function planReplay(input: {
  requests: readonly RecordedRequest[];
  stepStartedAt: Record<StepId, number>;
  channel: RecordedChannel;
  buttonAt: number;
}): ReplayPlan {
  const { requests, stepStartedAt, channel, buttonAt } = input;
  const triggers = requests.map((request) =>
    triggerOf(request.startedAt, request.step, stepStartedAt[request.step], requests, channel.readyAt),
  );
  const button = triggerOf(
    buttonAt,
    'open',
    stepStartedAt.open,
    // Another read that ended just before the button came is no reason for it.
    requests.map((request) =>
      CLOCK_READS.has(request.shape) ? request : { ...request, respondedAt: null, endedAt: Infinity },
    ),
    null,
  );
  return {
    requests: requests.map((request, index) => ({
      ...request,
      trigger: triggers[index] ?? { cause: { kind: 'step' }, gapMs: 0 },
      catchUp: isCatchUp(triggers, index),
    })),
    clockButton: button,
    // The page opens its channel in the first step, before anything can wait for it.
    channel: triggerOf(channel.openedAt, 'open', stepStartedAt.open, requests, null),
  };
}

/** What a person's requests carry: ids, and the job numbers the app's addresses are made of. */
export type PersonIds = {
  userId: string;
  recordId: string;
  jobIds: readonly string[];
  jobNumbers: readonly string[];
};

// eslint-disable-next-line no-restricted-syntax -- finds ids inside recorded text; it validates none
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const JOB_NUMBER = /\bAUF-\d+/g;

export function shapeOf(method: string, path: string): string {
  const url = new URL(path, 'http://app.invalid');
  // The read's kind tells the reads of one route apart; every other query value is data.
  const kind = url.searchParams.get('kind');
  return `${method} ${url.pathname.replace(UUID, ':id').replace(JOB_NUMBER, ':number')}${kind ? `?kind=${kind}` : ''}`;
}

/** Every id and job number of `text`, once. */
export function idsOf(text: string): string[] {
  return [...new Set([...(text.match(UUID) ?? []), ...(text.match(JOB_NUMBER) ?? [])])];
}

/** The ids and job numbers of `text` that neither the person, the company nor an operation explains. */
export function unexplainedIds(text: string, known: readonly string[]): string[] {
  return idsOf(text).filter((id) => !known.includes(id));
}

/** `text` with one person's ids and job numbers replaced by another's, at once, so no replacement is replaced again. */
export function asPerson(text: string, from: PersonIds, to: PersonIds): string {
  const next = new Map<string, string>([
    [from.userId, to.userId],
    [from.recordId, to.recordId],
  ]);
  for (const key of ['jobIds', 'jobNumbers'] as const)
    for (const [index, value] of from[key].entries()) {
      const other = to[key][index];
      if (!other) throw new Error(`The other person has no job at position ${index}.`);
      next.set(value, other);
    }
  const swap = (value: string): string => next.get(value) ?? value;
  return text.replace(UUID, swap).replace(JOB_NUMBER, swap);
}

const OPERATION_ID = /("operationId":")([0-9a-f-]{36})(")/g;

/** The operation ids of a request body: the page makes a new one for each act. */
export function operationIds(body: string): string[] {
  return [...body.matchAll(OPERATION_ID)].flatMap((match) => (match[2] ? [match[2]] : []));
}

function withNewOperation(body: string, operationId: string): string {
  return body.replace(OPERATION_ID, `$1${operationId}$3`);
}

/**
 * Next's `_rsc` value for a request's router headers. The server redirects a request whose value
 * does not match its headers, and the headers name the person's job.
 */
function rscParameter(headers: Record<string, string>): string {
  const parts = [
    headers['next-router-prefetch'] ?? '0',
    headers['next-router-segment-prefetch'] ?? '0',
    headers['next-router-state-tree'] ?? '0',
    headers['next-url'] ?? '0',
  ];
  return createHash('sha256').update(parts.join(',')).digest().subarray(0, 12).toString('base64url');
}

/** Whether `path` carries the value `rscParameter` computes; true for a path without one. */
export function hasExpectedRsc(path: string, headers: Record<string, string>): boolean {
  const recorded = new URL(path, 'http://app.invalid').searchParams.get('_rsc');
  return !recorded || recorded === rscParameter(headers);
}

export type PersonalRequest = { path: string; headers: Record<string, string>; body: string | null };

/** The recorded request as another person's page sends it; cookies come from that person's session. */
export function personalRequest(
  request: Pick<RecordedRequest, 'path' | 'headers' | 'body'>,
  from: PersonIds,
  to: PersonIds,
  operationId: string,
): PersonalRequest {
  const headers = Object.fromEntries(
    Object.entries(request.headers).map(([name, value]) => [name, asPerson(value, from, to)]),
  );
  const url = new URL(asPerson(request.path, from, to), 'http://app.invalid');
  let path = `${url.pathname}${url.search}`;
  const recorded = url.searchParams.get('_rsc');
  if (recorded) path = path.replace(`_rsc=${recorded}`, `_rsc=${rscParameter(headers)}`);
  return {
    path,
    headers,
    body: request.body === null ? null : withNewOperation(asPerson(request.body, from, to), operationId),
  };
}

export const PATTERNS = ['alone', 'minute', 'burst'] as const;
export type Pattern = (typeof PATTERNS)[number];

/** Three rounds, each pattern once in every position, so a drift of the machine hits all alike. */
export const ROUNDS: readonly (readonly Pattern[])[] = [
  ['alone', 'minute', 'burst'],
  ['burst', 'alone', 'minute'],
  ['minute', 'burst', 'alone'],
];

/** `count` arrivals spread over the window: evenly, each moved by up to half a gap, the same every time. */
export function arrivals(count: number, windowMs: number): number[] {
  const gap = windowMs / count;
  return Array.from({ length: count }, (_, index) => {
    const shift = createHash('sha256').update(`arrival ${index}`).digest().readUInt16BE(0) / 65_536;
    return Math.round((index + shift / 2) * gap);
  });
}

export type Summary = { count: number; median: number; p90: number; max: number };

/** Nearest rank: every number is one that was measured. */
export function summarize(values: readonly number[]): Summary | null {
  const sorted = [...values].sort((left, right) => left - right);
  const rank = (share: number): number => sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] ?? 0;
  if (!sorted.length) return null;
  return { count: sorted.length, median: rank(0.5), p90: rank(0.9), max: rank(1) };
}

/** What `left` holds more often than `right`, with how often. */
export function surplus(left: readonly string[], right: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const entry of left) counts.set(entry, (counts.get(entry) ?? 0) + 1);
  for (const entry of right) counts.set(entry, (counts.get(entry) ?? 0) - 1);
  return [...counts].filter(([, count]) => count > 0).map(([entry, count]) => `${count} x ${entry}`);
}

export type LockWait = { ms: number; lock: string; relation: string | null };

/** The waits of Postgres's own log (`log_lock_waits`): each one that ended, with its length and table. */
export function lockWaits(log: string): LockWait[] {
  const lines = log.split('\n');
  return lines.flatMap((line, index) => {
    const match = /acquired (\w+) on (\w+).* after ([\d.]+) ms/.exec(line);
    if (!match?.[1] || !match[2] || !match[3]) return [];
    // The context follows the entry, before the next entry of the log.
    const context: string[] = [line];
    for (const next of lines.slice(index + 1, index + 40)) {
      if (/ LOG: /.test(next)) break;
      context.push(next);
    }
    const relation = /(?:in relation "|update public\.|insert into public\.)(\w+)/i.exec(
      context.join('\n'),
    )?.[1];
    return [{ ms: Number(match[3]), lock: `${match[1]} on ${match[2]}`, relation: relation ?? null }];
  });
}
