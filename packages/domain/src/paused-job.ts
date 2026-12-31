import type { LiveClockState } from './clock-state';

// The job a break interrupted. The server names it in `resumeActivity` only while the person may clock on
// it, so not once the office finished or parked it. A phone that knew the job keeps it as `pausedJobId`, for
// what it shows and stores of the job (docs/technical/phone-store.md, "The clock"). No action offers,
// names or sends it.

/** The job the running break interrupted; null without a break, or when nobody names one. */
export function pausedJobOf({ currentActivity, resumeActivity, pausedJobId }: LiveClockState): string | null {
  return currentActivity?.kind === 'break' ? (resumeActivity?.jobId ?? pausedJobId ?? null) : null;
}

/** The one job the person is clocked in on, also through a break. */
export function jobOnClock(clock: LiveClockState): string | null {
  return clock.isClockedIn ? (clock.activeJobId ?? pausedJobOf(clock)) : null;
}

/**
 * `next`, a clock the server answered, with the job its break interrupted when only `before` names it.
 * `before` must be the same break or the step directly before it: after a step the phone did not see, the
 * break may have interrupted something else. Without such a job it is `next` itself.
 */
export function withPausedJob(next: LiveClockState, before: LiveClockState | null): LiveClockState {
  if (next.currentActivity?.kind !== 'break' || pausedJobOf(next) !== null) return next;
  if (!before || next.sessionId === null || before.sessionId !== next.sessionId) return next;
  const sameBreak = next.currentSegmentId !== null && before.currentSegmentId === next.currentSegmentId;
  // Each step of the clock raises the version of its session by one.
  const stepBefore = before.sessionVersion !== null && before.sessionVersion + 1 === next.sessionVersion;
  const pausedJobId = sameBreak ? pausedJobOf(before) : stepBefore ? before.activeJobId : null;
  return pausedJobId === null ? next : { ...next, pausedJobId };
}
