import { clockJobLabel, TIME_ACTIVITY_LABELS } from '@werkflow/copy/clock-actions';
import { recentTimeLabel } from '@werkflow/copy/recent-time-label';
import { formatBerlinLocalDate, formatBerlinLocalDateTime } from '@werkflow/domain/berlin';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { END_AFTER_UPDATE } from '@/clock-messages';

/** What runs since when: „Arbeit seit 07:12 Uhr“. A start on an earlier day names it, so it never reads as today's. */
export function activityLine(
  { isClockedIn, currentActivity, statusStartedAt }: LiveClockState,
  now: Date,
): string {
  if (!isClockedIn) return 'Nicht eingestempelt';
  const activity = currentActivity ? TIME_ACTIVITY_LABELS[currentActivity.kind] : 'Laufende Erfassung';
  if (!statusStartedAt) return activity;
  const earlier = formatBerlinLocalDate(statusStartedAt) < formatBerlinLocalDate(now);
  return `${activity} seit ${earlier ? recentTimeLabel(statusStartedAt, now) : formatBerlinLocalDateTime(statusStartedAt).slice(11, 16)} Uhr`;
}
/** The job the running time counts for; null without one, and while a break runs. */
export const jobLine = ({ currentActivity, activeJobInfo }: LiveClockState): string | null =>
  currentActivity?.allocationKind === 'job' ? clockJobLabel(activeJobInfo) : null;

export const TOTAL = 'Gesamtzeit';
/** In place of a total the phone cannot count. */
export const NO_TOTAL = '—';
/** New words: the end is one tap away on this card, so it asks first. */
export const endQuestion = (clock: LiveClockState, now: Date): { title: string; message: string } => ({
  title: 'Erfassung beenden?',
  message: activityLine(clock, now),
});
export const END = 'Erfassung beenden';
export const endFailed = (outdated: boolean): { title: string; message: string } => ({
  title: END,
  message: outdated
    ? END_AFTER_UPDATE
    : 'Die Erfassung konnte nicht beendet werden. Bitte versuche es erneut.',
});
