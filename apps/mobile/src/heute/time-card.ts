import { deriveClockActions, isSameActivitySelection, type ClockAction } from '@werkflow/copy/clock-actions';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { todayTotalMs } from '@werkflow/domain/today-total';
import { needsReview, type createClock } from '@/clock/clock';

// What the time card on „Heute“ shows of the clock. The clock itself is src/clock/clock.ts, the same as
// the sheet's, and the steps are the sheet's own.

/** A step one tap takes: an activity, or the end. A step that asks for a job first stays on the sheet. */
export type CardAction = Extract<ClockAction, { kind: 'transition' | 'end' }>;

/** The likeliest step and the end while the clock runs, else the two starts; none for a session only the web can settle. */
export function cardActions(clock: LiveClockState): CardAction[] {
  if (needsReview(clock)) return [];
  const actions = deriveClockActions(clock);
  const steps = actions.filter((action) => action.kind === 'transition');
  if (!clock.isClockedIn) return steps.slice(0, 2);
  return [...steps.slice(0, 1), ...actions.filter((action) => action.kind === 'end')];
}

const twoDigits = (value: number): string => String(value).padStart(2, '0');

/** Today's total at `now`: „03:24“ with „:10“ beside it, and as a screen reader says it. */
export function cardFigure(
  clock: LiveClockState,
  now: Date,
): { time: string; seconds: string; spoken: string } {
  const total = Math.floor(todayTotalMs(clock, now) / 1000);
  const [hours, minutes] = [Math.floor(total / 3600), Math.floor(total / 60) % 60];
  return {
    time: `${twoDigits(hours)}:${twoDigits(minutes)}`,
    seconds: `:${twoDigits(total % 60)}`,
    spoken: hours === 0 ? `${minutes} Min.` : `${hours} Std. ${minutes} Min.`,
  };
}

/**
 * Ends the time after the person said yes in a dialog. The clock may have changed while it was open:
 * where nothing runs any more there is nothing left to do. `refused` needs a word of its own, `unsaved`
 * has its banner.
 */
export async function endAfterQuestion(
  clock: Pick<ReturnType<typeof createClock>, 'state' | 'act'>,
  asked: LiveClockState,
): Promise<'ended' | 'unsaved' | 'refused'> {
  const current = clock.state().shown.state;
  if (!current) return 'refused';
  if (!current.isClockedIn) return 'ended';
  // A local start or switch has no segment id yet. Ask again once the server assigns one:
  // matching times alone cannot prove that the server recorded this phone's tap.
  if (
    current.sessionId !== asked.sessionId ||
    current.sessionVersion !== asked.sessionVersion ||
    current.currentSegmentId !== asked.currentSegmentId ||
    current.clockInTime !== asked.clockInTime ||
    current.statusStartedAt !== asked.statusStartedAt ||
    (current.currentActivity !== asked.currentActivity &&
      !isSameActivitySelection(current.currentActivity, asked.currentActivity))
  )
    return 'refused';
  if (await clock.act(null)) return 'ended';
  return clock.state().unsaved ? 'unsaved' : 'refused';
}
