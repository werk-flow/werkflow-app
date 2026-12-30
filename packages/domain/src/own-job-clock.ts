import type { LiveClockState } from './clock-state';

/**
 * Whether the person's own running time keeps the job from completing. The server counts open work and
 * callout time on the job (`activeJobClocks`); travel, breaks and other activities do not hold
 * completion. A legacy open entry carries no activity, so its job stands for it.
 */
export function ownClockCountsOnJob(
  clock: Pick<LiveClockState, 'isClockedIn' | 'currentActivity' | 'legacyOpen' | 'activeJobId'>,
  jobId: string,
): boolean {
  if (!clock.isClockedIn) return false;
  const activity = clock.currentActivity;
  if (!activity) return clock.legacyOpen && clock.activeJobId === jobId;
  return (activity.kind === 'work' || activity.kind === 'callout') && activity.jobId === jobId;
}
