import type { LiveClockState } from './clock-state';

// The job a break interrupted. The server names it in `resumeActivity` only while the person may clock on
// it, so not once the office finished or parked it. A phone that knew the job keeps it as `pausedJobId`, for
// what it shows and stores of the job (docs/technical/phone-store.md, "The clock"). No action offers,
// names or sends it.

/**
 * Whether the server named work without a job, as it does when it leaves the job out. Only then may the
 * phone's memory speak: any other activity is what the clock goes on with.
 */
const mayWithhold = ({ resumeActivity }: LiveClockState): boolean =>
  resumeActivity?.allocationKind === 'unallocated';

/** The job the running break interrupted; null without a break, or when nobody names one. */
export function pausedJobOf(clock: LiveClockState): string | null {
  if (clock.currentActivity?.kind !== 'break') return null;
  return clock.resumeActivity?.jobId ?? (mayWithhold(clock) ? (clock.pausedJobId ?? null) : null);
}

/** The one job the person is clocked in on, also through a break. */
export function jobOnClock(clock: LiveClockState): string | null {
  return clock.isClockedIn ? (clock.activeJobId ?? pausedJobOf(clock)) : null;
}

/** What a break that starts on `before` remembers: the job it interrupts, when the server already withholds it. */
export function interruptedBy(before: LiveClockState): Pick<LiveClockState, 'pausedJobId'> {
  const pausedJobId = mayWithhold(before) ? jobOnClock(before) : null;
  return pausedJobId === null ? {} : { pausedJobId };
}

/**
 * `next`, a clock the server answered, with the job its break interrupted when only `before` names it.
 * `before` must be the same break. The work before it proves nothing: an approved correction can take the
 * job off that work without a new version of the session. Without such a job it is `next` itself.
 */
export function withPausedJob(next: LiveClockState, before: LiveClockState | null): LiveClockState {
  if (next.currentActivity?.kind !== 'break' || !mayWithhold(next) || pausedJobOf(next) !== null) return next;
  if (!before || next.sessionId === null || before.sessionId !== next.sessionId) return next;
  if (next.currentSegmentId === null || before.currentSegmentId !== next.currentSegmentId) return next;
  const pausedJobId = pausedJobOf(before);
  return pausedJobId === null ? next : { ...next, pausedJobId };
}
