import { z } from 'zod';

import { idsOf, type PersonIds, type StepId } from './replay-plan';

// What only the right person's answer holds, for each request the morning clock-in replays
// (werk-flow/werkflow-planning#1225). The app sends "not found" and some refusals with status 200,
// so a status alone would count an empty page as a fast one.

type PersonKey = keyof PersonIds;
/** What the browser's own answer held: which of the person's ids, whether it led elsewhere, and the clock. */
export type AnswerFacts = {
  own: { key: PersonKey; index: number }[];
  leaves: boolean;
  /** Null when the answer is no clock state. */
  clockedIn: boolean | null;
};
/** For an answer the browser kept nothing of. */
export const NO_FACTS: AnswerFacts = { own: [], leaves: false, clockedIn: null };

const KEYS: readonly PersonKey[] = ['userId', 'recordId', 'jobIds', 'jobNumbers'];
const valuesOf = (person: PersonIds, key: PersonKey): readonly string[] => [person[key]].flat();
/** Next's marks of a redirect or a "not found" inside an answer that already said 200. */
const LEAVES = /NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK/;

export function answerFacts(body: string, person: PersonIds): AnswerFacts {
  const held = new Set(idsOf(body));
  return {
    own: KEYS.flatMap((key) =>
      valuesOf(person, key).flatMap((value, index) => (held.has(value) ? [{ key, index }] : [])),
    ),
    leaves: LEAVES.test(body),
    clockedIn: clockOf(body)?.isClockedIn ?? null,
  };
}

const todaySchema = z.looseObject({
  userId: z.string(),
  assignments: z.array(z.looseObject({ jobId: z.string() })),
});
const successSchema = z.looseObject({ success: z.literal(true) });
const clockSchema = z.looseObject({
  success: z.literal(true),
  state: z.looseObject({ isClockedIn: z.boolean(), sessionId: z.string().nullable() }),
});

function parsedJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    // -- fails closed: every schema below refuses null, so an unreadable answer counts as wrong
    return null;
  }
}

function clockOf(body: string): { isClockedIn: boolean; sessionId: string | null } | null {
  const clock = clockSchema.safeParse(parsedJson(body));
  return clock.success ? clock.data.state : null;
}

/** `before`: answered before the tap; `after`: asked after the clock-in's answer; `during`: anything else. */
export type ClockInTime = 'before' | 'during' | 'after';

/**
 * What a clock state must say; null when both are right. Between the tap and the clock-in's answer
 * a read may still find the person clocked out, and so may one after a clock-in that failed. The
 * start page's own reads may come before the tap or after it: a person does not wait for them.
 */
export function expectedClock(step: StepId, recorded: boolean | null, time: ClockInTime): boolean | null {
  if (time === 'before') return false;
  return time === 'during' || (step === 'clock-in' && recorded === false) ? null : true;
}

/** The app's own words for a read or a page it could not finish, sent with status 200. */
export function ownFailure(body: string): string | null {
  const named = /^\{"success":false,"error":"(load_failed|unexpected_error)"/.exec(body)?.[1];
  if (named) return named;
  return /:E\{\\?"digest\\?":\\?"(?!NEXT_|BAILOUT|DYNAMIC)/.test(body)
    ? 'the page named an error of its own'
    : null;
}

const sameSet = (left: readonly string[], right: readonly string[]): boolean =>
  new Set(left).size === new Set(right).size && left.every((value) => right.includes(value));

type Judged = {
  shape: string;
  step: StepId;
  path: string;
  action: boolean;
  /** `expectedClock` for this request. */
  clockedIn: boolean | null;
};

/** What a route's answer must say by its own contract; null when it does, or when none is named. */
function brokenContract(request: Judged, body: string, person: PersonIds): string | null {
  const { shape, step, path, action, clockedIn } = request;
  const { pathname } = new URL(path, 'http://app.invalid');
  const job = person.jobNumbers.findIndex((number) => pathname === `/auftraege/${number}`);
  if (job >= 0)
    return idsOf(body).includes(person.jobIds[job] ?? '') ? null : 'the job page lacks the own job';
  if (action)
    return step !== 'clock-in' || body.includes('"success":true') ? null : 'the clock-in names no success';
  if (pathname === '/api/field-sync/v1/today') {
    const today = todaySchema.safeParse(parsedJson(body));
    if (!today.success || today.data.userId !== person.userId) return "today is not the person's";
    const jobs = today.data.assignments.map((assignment) => assignment.jobId);
    return sameSet(jobs, person.jobIds) ? null : "today lacks the person's visits";
  }
  if (shape.endsWith('/api/time-tracking-state?kind=clock')) {
    const clock = clockOf(body);
    if (!clock) return 'the clock state names no success';
    const expected = clockedIn ?? clock.isClockedIn;
    return clock.isClockedIn === expected && (clock.sessionId !== null) === expected
      ? null
      : `the clock state is not ${expected ? 'clocked in' : 'clocked out'}`;
  }
  if (pathname.startsWith('/api/'))
    return successSchema.safeParse(parsedJson(body)).success ? null : 'the answer names no success';
  return null;
}

/** Why `body` is not the right answer for `person`; null when it is. */
export function wrongAnswer(
  request: Judged,
  body: string,
  person: PersonIds,
  recorded: AnswerFacts,
): string | null {
  const broken = brokenContract(request, body, person);
  if (broken) return broken;
  if (!recorded.leaves && LEAVES.test(body)) return 'the answer leads elsewhere';
  const held = new Set(idsOf(body));
  const missing = recorded.own.filter(({ key, index }) => !held.has(valuesOf(person, key)[index] ?? ''));
  return missing.length ? `the answer lacks the own ${missing.map(({ key }) => key).join(', ')}` : null;
}

/**
 * How the replay is judged when the browser kept nothing of an answer: a page that cancels a read
 * leaves no text. A page piece is asked once more as the same person; a route with a contract of its
 * own needs no example; anything else cannot be judged.
 */
export function judgedWithoutText(request: {
  method: string;
  step: StepId;
  path: string;
  action: boolean;
}): 'ask again' | 'contract' | 'nothing' {
  const { pathname } = new URL(request.path, 'http://app.invalid');
  if (request.action) return request.step === 'clock-in' ? 'contract' : 'nothing';
  if (request.method !== 'GET') return 'nothing';
  return pathname.startsWith('/api/') ? 'contract' : 'ask again';
}

const calendarSchema = z.looseObject({
  success: z.literal(true),
  entries: z.array(z.looseObject({ userId: z.string(), isRunning: z.boolean().optional() })),
  jobs: z.array(z.looseObject({ jobId: z.string().nullish() })),
});

export type OfficeView = { running: number; jobs: number };

/** How many of the people an office calendar shows at work, and how many of the day's jobs it holds. */
export function officeView(body: string, users: readonly string[], jobs: readonly string[]): OfficeView {
  const calendar = calendarSchema.safeParse(parsedJson(body));
  if (!calendar.success) return { running: 0, jobs: 0 };
  const running = new Set(calendar.data.entries.flatMap((entry) => (entry.isRunning ? [entry.userId] : [])));
  const planned = new Set(calendar.data.jobs.map((job) => job.jobId));
  return {
    running: new Set(users.filter((user) => running.has(user))).size,
    jobs: new Set(jobs.filter((job) => planned.has(job))).size,
  };
}
