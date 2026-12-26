import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import fc from 'fast-check';
import {
  JOBS,
  SHAPES,
  TODAY_NOW,
  coveredMinutes,
  drawDays,
  drawSaves,
  scenarioInstant,
  type WorkPiece,
} from '@/lib/testing/block-save-scenarios';
import { approvedTimeOfJob } from '@/lib/orders/billing-time';
import { DAY_MINUTES } from '@/lib/testing/time-correction-arbitraries';
import { brokenDayRule } from '@/lib/time-tracking/entry-block-rules';
import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import { isInEntryWindow } from '@/lib/time-tracking/work-sessions';
import { addsWorkOnStampedTime } from './added-overlap';
import { enteredTimeThatCounts } from './entered-time';
import { applyApprovedTimeCorrections } from './projection';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Calendar edits": for every minute, count the pieces of work that cover it. The count shares no
// code with the check. A new break that the day rules accept leaves each job its drawn minutes.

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

const isNew = ({ id }: { id: string }) => id.startsWith('new-');

/** Whether no piece of work starts before another one ends, so that the readers pair each by itself. */
function lieApart(pieces: readonly WorkPiece[]): boolean {
  const ranges = pieces
    .filter(({ marks }) => marks.length > 0)
    .map(({ marks }) => {
      const minutes = marks.map(({ minute }) => minute);
      // Work without an end holds the minute of its last time.
      const isEnded = marks.some(({ entryType }) => entryType === 'clock_out');
      return { start: Math.min(...minutes), end: Math.max(...minutes) + (isEnded ? 0 : 1) };
    })
    .toSorted((left, right) => left.start - right.start || left.end - right.end);
  return ranges.every(({ end }, index) => end <= (ranges[index + 1]?.start ?? end));
}

/** The closed minutes of work and travel on each job, by the pieces of work as they were drawn. */
function drawnJobMinutes(pieces: readonly WorkPiece[]): Record<string, number> {
  const kinds = JOBS.flatMap((job) => (['work', 'travel'] as const).map((kind) => ({ job, kind })));
  return Object.fromEntries(
    kinds.map(({ job, kind }) => [
      `${job} ${kind}`,
      pieces
        .filter(({ countsAs }) => countsAs.job === job && countsAs.kind === kind)
        .reduce((sum, { marks }) => sum + coveredMinutes(marks, 0).size, 0),
    ]),
  );
}

/**
 * What the day rules say to a new break of the block, and the billed minutes of each job once it is
 * saved, for every start the database may take the job of the work after the break from.
 */
function saveNewBreak(
  { edited, others, entered }: ReturnType<typeof drawDays>,
  after: WorkPiece,
  now: number,
) {
  const applications = [edited, ...others].flatMap(({ corrections }) => corrections);
  const beside = entered.flatMap(({ entries }) => entries);
  const newBreak = after.entries.filter(isNew);
  const stored = [...after.entries.filter((entry) => !isNew(entry)), ...beside];
  const recorded = [...edited.entries, ...beside];
  const time = enteredTimeThatCounts({ organizationId: 'org', userId: 'person' }, [
    { window: { fromMs: 0, toMs: 0 }, stamped: [], applications },
  ]);
  const placesBefore = new Map(recorded.map(({ id, timestamp }) => [id, timestamp]));
  const rule = brokenDayRule(
    {
      changes: stored
        .filter(({ id, timestamp }) => placesBefore.get(id) !== timestamp && !time.isReplaced(id))
        .map(({ id, timestamp }) => ({ id, timestamp })),
      removedIds: [],
    },
    new Set([...recorded, ...stored].map(entryBusinessDate)),
    { recorded: time.counted(recorded), kept: time.counted(stored), stored, newBreaks: [newBreak] },
  );

  // The function takes the last recorded start before the break's end, a clock-in first.
  const starts = stored.filter(
    ({ entryType, timestamp }) =>
      (entryType === 'clock_in' || entryType === 'break_end') && timestamp < (newBreak[1]?.timestamp ?? ''),
  );
  const last = starts
    .map(({ timestamp }) => timestamp)
    .toSorted()
    .at(-1);
  const atLast = starts.filter(({ timestamp }) => timestamp === last);
  const clockIns = atLast.filter(({ entryType }) => entryType === 'clock_in');
  const taken = clockIns.length > 0 ? clockIns : atLast;
  const stamped = others.filter((piece) => piece.isStamped).flatMap(({ entries }) => entries);
  const billedWith = (jobId: string | null) => {
    const written = newBreak.map((entry) => (entry.entryType === 'break_end' ? { ...entry, jobId } : entry));
    const counted = applyApprovedTimeCorrections([...stored, ...written, ...stamped], applications, 'org');
    return Object.fromEntries(
      JOBS.flatMap((job) => {
        const sources = approvedTimeOfJob(job, counted, new Date(scenarioInstant(now)));
        const minutesOf = (kind: string) =>
          Math.round((sources.find((source) => source.kind === kind)?.thousandths ?? 0) * 0.06);
        return [
          [`${job} work`, minutesOf('time')],
          [`${job} travel`, minutesOf('travel')],
        ];
      }),
    );
  };
  return {
    rule,
    billed: taken.length > 0 ? taken.map(({ jobId }) => billedWith(jobId)) : [billedWith(null)],
    /** Whether the function finds a start on the day of the break, and one of another block. */
    isOnDay: taken.some((start) =>
      newBreak.some((entry) => entryBusinessDate(entry) === entryBusinessDate(start)),
    ),
    isOfOther: taken.some((start) => !after.entries.includes(start)),
  };
}

describe('A direct change of one block beside all other work', () => {
  afterEach(() => {
    setSystemTime();
  });

  test('is refused exactly when it covers a minute other work covers, and a new break leaves every job its time', () => {
    const drawn = new Map<string, number>();
    const reach = (shape: string) => drawn.set(shape, (drawn.get(shape) ?? 0) + 1);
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
          reached.forEach(reach);
          expect(isRefusedByCheck(days, after, now)).toBe(isRefused);
          if (!after.entries.some(isNew) || !lieApart([...days.others, after])) continue;
          const { rule, billed, isOnDay, isOfOther } = saveNewBreak(days, after, now);
          const isRight = billed.every((minutes) =>
            Bun.deepEquals(minutes, drawnJobMinutes([...days.others, after])),
          );
          if (!rule) {
            expect(isRight).toBe(true);
            reach('new break: saved');
          }
          if (rule?.error === 'break_in_corrected_time') {
            // Time without an end is not billed yet, and a day without a recorded start names no job.
            const isBilled = after.marks.some(({ entryType }) => entryType === 'clock_out');
            if (isBilled && isOnDay) expect(isRight).toBe(false);
            reach('new break: refused');
            if (isOfOther) reach("new break: refused, after another block's recorded start");
          }
        }
      }),
    );
    // No shape stays untested, however the draws fall.
    expect(SHAPES.filter((shape) => !drawn.has(shape))).toEqual([]);
  });
});
