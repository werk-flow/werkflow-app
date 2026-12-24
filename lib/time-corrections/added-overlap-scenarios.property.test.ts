import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import fc from 'fast-check';
import {
  SHAPES,
  TODAY_NOW,
  coveredMinutes,
  drawDays,
  drawSaves,
  scenarioInstant,
  type WorkPiece,
} from '@/lib/testing/block-save-scenarios';
import { DAY_MINUTES } from '@/lib/testing/time-correction-arbitraries';
import { isInEntryWindow } from '@/lib/time-tracking/work-sessions';
import { addsWorkOnStampedTime } from './added-overlap';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Calendar edits": for every minute, count the pieces of work that cover it. The count shares no
// code with the check.

/** Whether the check refuses the save on one of the days that hold the block before or after it. */
function isRefusedByCheck(
  { edited, others }: ReturnType<typeof drawDays>,
  after: WorkPiece,
  now: number,
): boolean {
  const entriesOn = (isStamped: boolean) =>
    others.filter((piece) => piece.isStamped === isStamped).flatMap((piece) => piece.entries);
  const isTouched = (day: number) =>
    [...edited.stored, ...after.stored].some(
      ({ minute }) => minute >= day * DAY_MINUTES && minute <= (day + 1) * DAY_MINUTES,
    );
  return [0, 1].filter(isTouched).some((day) => {
    const window = {
      fromMs: scenarioInstant(day * DAY_MINUTES),
      toMs: scenarioInstant((day + 1) * DAY_MINUTES) - 1,
    };
    return addsWorkOnStampedTime({
      userId: 'person',
      organizationId: 'org',
      window,
      before: [...edited.entries, ...entriesOn(false)],
      after: [...after.entries, ...entriesOn(false)],
      stamped: entriesOn(true).filter((entry) => isInEntryWindow(entry, window)),
      applications: [edited, ...others].flatMap((piece) => piece.corrections),
      now: scenarioInstant(now),
    });
  });
}

describe('A direct change of one block beside all other work', () => {
  afterEach(() => {
    setSystemTime();
  });

  test('is refused exactly when the edited block covers a minute other work covers, for every shape of a day', () => {
    const drawn = new Map<string, number>();
    fc.assert(
      fc.property(fc.gen(), (draw) => {
        const days = drawDays(draw);
        const now = days.isToday ? TODAY_NOW : 3 * DAY_MINUTES;
        setSystemTime(scenarioInstant(now));
        const covered = (piece: WorkPiece) => coveredMinutes(piece.marks, days.isToday ? now : 0);
        const before = covered(days.edited);
        // For every minute, how many pieces of other work cover it.
        const others = new Map<number, number>();
        for (const minute of days.others.flatMap((piece) => [...covered(piece)]))
          others.set(minute, (others.get(minute) ?? 0) + 1);
        const isTaken = (minute: number) => (others.get(minute) ?? 0) > 0;

        for (const { after, shapes } of drawSaves(draw, days)) {
          const isRefused = [...covered(after)].some((minute) => isTaken(minute) && !before.has(minute));
          const reached = [
            ...days.shapes,
            ...shapes,
            isRefused ? 'refused' : 'allowed',
            ...([...before].some(isTaken) ? ['an overlap from before'] : []),
          ];
          for (const shape of reached) drawn.set(shape, (drawn.get(shape) ?? 0) + 1);
          expect(isRefusedByCheck(days, after, now)).toBe(isRefused);
        }
      }),
    );
    // No shape stays untested, however the draws fall.
    expect(SHAPES.filter((shape) => !drawn.has(shape))).toEqual([]);
  });
});
