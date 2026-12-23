import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import fc from 'fast-check';
import { MINUTE_MS, correctionFact, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import type { TimeEntry, TimeEntryType } from '@/lib/time-tracking/types';
import { addsWorkOnStampedTime } from './added-overlap';
import type { TimeCorrectionApplicationProjection } from './types';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Calendar edits": a direct change never makes time count twice that did not count twice before,
// and it never traps a block that already lies on stamped time. The oracle counts minutes of the
// day one by one.

const DAY = Date.parse('2026-07-14T22:00:00.000Z');
const DAY_MINUTES = 24 * 60;
const WINDOW = { fromMs: DAY, toMs: DAY + DAY_MINUTES * MINUTE_MS - 1 };

type Block = { start: number; end: number };
const at = (minute: number) => DAY + minute * MINUTE_MS;

/** Up to three blocks of a day that neither meet nor overlap, in time order. */
const blocksArbitrary: fc.Arbitrary<Block[]> = fc
  .uniqueArray(fc.integer({ min: 0, max: DAY_MINUTES - 1 }), { minLength: 0, maxLength: 6 })
  .map((drawn) => {
    const minutes = drawn.toSorted((left, right) => left - right);
    return Array.from({ length: Math.floor(minutes.length / 2) }, (_, index) => ({
      start: minutes[index * 2] ?? 0,
      end: minutes[index * 2 + 1] ?? 0,
    }));
  });

const entriesOf = (blocks: readonly Block[], prefix: string, stamped = false): TimeEntry[] =>
  blocks.flatMap(({ start, end }, index) =>
    (['clock_in', 'clock_out'] as const).map((entryType) =>
      recordedEntry(
        `${prefix}-${index}-${entryType}`,
        entryType,
        at(entryType === 'clock_in' ? start : end),
        {
          ...(stamped
            ? { canonicalSegmentId: `segment-${index}`, sourceKind: 'canonical_segment' as const }
            : {}),
        },
      ),
    ),
  );

/** Each stamped block corrected to the one of `corrected` at its place; without one the correction removes it. */
const correctionsOf = (
  stamped: readonly Block[],
  corrected: readonly Block[],
): TimeCorrectionApplicationProjection[] =>
  stamped.map((_, index) => {
    const block = corrected[index];
    return {
      applicationId: `correction-${index}`,
      requestId: `correction-${index}`,
      appliedAt: '2026-07-16T10:00:00Z',
      appliedBy: 'reviewer',
      sourceFingerprint: '',
      sources: [{ kind: 'canonical_segment', id: `segment-${index}`, version: 'v1' }],
      snapshot: {
        schemaVersion: 1,
        facts: block
          ? [
              correctionFact(`fact-${index}-in`, 'clock_in', at(block.start)),
              correctionFact(`fact-${index}-out`, 'clock_out', at(block.end)),
            ]
          : [],
      },
    };
  });

const adds = (
  before: readonly Block[],
  after: readonly Block[],
  stamped: readonly Block[],
  applications: TimeCorrectionApplicationProjection[] = [],
) =>
  addsWorkOnStampedTime({
    userId: 'person',
    organizationId: 'org',
    window: WINDOW,
    before: entriesOf(before, 'entered'),
    after: entriesOf(after, 'entered'),
    stamped: entriesOf(stamped, 'stamped', true),
    applications,
    now: at(DAY_MINUTES * 2),
  });

/** The minutes of the day that lie in one of `first` and in one of `second`. */
const sharedMinutes = (first: readonly Block[], second: readonly Block[]): number[] =>
  Array.from({ length: DAY_MINUTES }, (_, minute) => minute).filter((minute) =>
    [first, second].every((blocks) => blocks.some(({ start, end }) => start <= minute && minute < end)),
  );

/** One recorded entry of two days; an end may lie on its day's last midnight. */
type Letter = { id: string; entryType: TimeEntryType; day: number; minute: number };
const placeOf = ({ day, minute }: Letter) => day * DAY_MINUTES + minute;
/** At one minute an end comes before the start that follows it. */
const TYPE_ORDER: readonly TimeEntryType[] = ['break_end', 'clock_out', 'clock_in', 'break_start'];
const byPlace = (left: Letter, right: Letter) =>
  placeOf(left) - placeOf(right) || TYPE_ORDER.indexOf(left.entryType) - TYPE_ORDER.indexOf(right.entryType);
const letterEntry = (entry: Letter) => recordedEntry(entry.id, entry.entryType, at(placeOf(entry)));

/** Clock-ins that open work, breaks inside it, a resuming clock-in after a break, and a day that may end open. */
const IN_ORDER = /^(?:i(?:sei?)*s?o)*(?:i(?:sei?)*s?)?$/;

/**
 * Entries of two days in any order of types: missing starts and ends included, and the pair of a
 * break end and a clock-in at one minute that resumes work the old way.
 */
const lettersArbitrary: fc.Arbitrary<Letter[]> = fc
  .uniqueArray(
    fc.record({
      day: fc.constantFrom(0, 1),
      minute: fc.integer({ min: 1, max: 48 }).map((slot) => slot * 30),
      type: fc.constantFrom('clock_in', 'break_start', 'break_end', 'clock_out', 'resume'),
    }),
    { maxLength: 12, selector: ({ day, minute }) => day * DAY_MINUTES + minute },
  )
  .map((drawn) =>
    drawn
      .flatMap(({ day, minute, type }): Letter[] => {
        const id = `${day}-${minute}`;
        if (minute === DAY_MINUTES)
          return [{ id, day, minute, entryType: type === 'clock_in' ? 'clock_out' : 'break_end' }];
        if (type !== 'resume') return [{ id, day, minute, entryType: type }];
        return [
          { id, day, minute, entryType: 'break_end' },
          { id: `${id}-resumed`, day, minute, entryType: 'clock_in' },
        ];
      })
      .toSorted(byPlace),
  );

const LETTERS = { clock_in: 'i', break_start: 's', break_end: 'e', clock_out: 'o' } as const;
const wordOf = (entries: readonly Letter[], day: number) =>
  entries
    .filter((entry) => entry.day === day)
    .map(({ entryType }) => LETTERS[entryType])
    .join('');

/**
 * Two days before and after a save the day rules allow. Either the days are in order after it and
 * each entry stayed, came from another place or is new, beside entries the save removed. Or the
 * save took whole breaks from days in any order.
 */
const savedDaysArbitrary: fc.Arbitrary<{ before: Letter[]; after: Letter[] }> = fc
  .tuple(lettersArbitrary, lettersArbitrary, fc.array(fc.nat({ max: 5 }), { minLength: 24, maxLength: 24 }))
  .map(([drawn, others, fates]) => {
    if (fates[0] === 0) {
      const after = drawn.filter(
        ({ entryType, day }, index) =>
          !(
            entryType === 'break_start' &&
            drawn[index + 1]?.entryType === 'break_end' &&
            drawn[index + 1]?.day === day
          ) &&
          !(
            entryType === 'break_end' &&
            drawn[index - 1]?.entryType === 'break_start' &&
            drawn[index - 1]?.day === day
          ),
      );
      return { before: drawn, after };
    }
    // An entry that would break the order of its day is left out.
    const after = drawn.reduce<Letter[]>((kept, entry) => {
      const next = [...kept, entry];
      return IN_ORDER.test(wordOf(next, entry.day)) ? next : kept;
    }, []);
    const spare = [...others];
    const before = after.flatMap((entry, index) => {
      const fate = fates[index] ?? 5;
      if (fate > 2) return [entry];
      const elsewhere = fate > 0 ? spare.pop() : undefined;
      return elsewhere ? [{ ...elsewhere, id: entry.id }] : [];
    });
    const taken = new Set<string>();
    const keyOf = (entry: Letter) => `${placeOf(entry)} ${entry.entryType}`;
    return {
      after,
      before: [...before, ...spare.map((entry) => ({ ...entry, id: `removed-${entry.id}` }))]
        .filter((entry) => !taken.has(keyOf(entry)) && taken.add(keyOf(entry)))
        .toSorted(byPlace),
    };
  });

/**
 * The minutes of the day whose last entry before opens work and whose next one closes it. Without a
 * next one, work of today runs until `openUntil`.
 */
function workedMinutes(entries: readonly Letter[], day: number, openUntil: number): Set<number> {
  const ofDay = entries.filter((entry) => entry.day === day);
  return new Set(
    Array.from({ length: DAY_MINUTES }, (_, minute) => minute).filter((minute) => {
      const last = ofDay.findLast((entry) => entry.minute <= minute)?.entryType;
      const next = ofDay.find((entry) => entry.minute > minute)?.entryType;
      const isClosed = next ? next === 'break_start' || next === 'clock_out' : minute < openUntil;
      return (last === 'clock_in' || last === 'break_end') && isClosed;
    }),
  );
}

/** Half hours of the day, its last midnight included. */
const slotArbitrary = fc.integer({ min: 0, max: 48 }).map((slot) => slot * 30);

/** How a block's boundary is stored: as recorded, corrected from another time, or missed and added later. */
const boundaryArbitrary = fc.record({
  kind: fc.constantFrom('recorded', 'corrected', 'missed'),
  recordedAt: slotArbitrary,
});
type Boundary = { kind: 'recorded' | 'corrected' | 'missed'; recordedAt: number };

/** The recorded entries of a block and the corrections that give it its effective times. */
function recordedBlock(name: string, block: Block, start: Boundary, end: Boundary) {
  const boundaries = [
    { ...start, id: `${name}-in`, entryType: 'clock_in' as const, minute: block.start },
    { ...end, id: `${name}-out`, entryType: 'clock_out' as const, minute: block.end },
  ];
  return {
    entries: boundaries.flatMap(({ kind, id, entryType, minute, recordedAt }) =>
      kind === 'missed' ? [] : [recordedEntry(id, entryType, at(kind === 'recorded' ? minute : recordedAt))],
    ),
    corrections: boundaries.flatMap(
      ({ kind, id, entryType, minute }): TimeCorrectionApplicationProjection[] =>
        kind === 'recorded'
          ? []
          : [
              {
                applicationId: `correction-${id}`,
                requestId: `correction-${id}`,
                appliedAt: '2026-07-16T10:00:00Z',
                appliedBy: 'reviewer',
                sourceFingerprint: '',
                sources: kind === 'corrected' ? [{ kind: 'legacy_entry', id, version: 'v1' }] : [],
                snapshot: { schemaVersion: 1, facts: [correctionFact(`fact-${id}`, entryType, at(minute))] },
              },
            ],
    ),
  };
}

/** Whether clock-ins and clock-outs take turns, from a clock-in on, at different times. */
const isInOrder = (entries: readonly TimeEntry[]) =>
  new Set(entries.map(({ timestamp }) => timestamp)).size === entries.length &&
  entries
    .toSorted((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp))
    .every(({ entryType }, index) => entryType === (index % 2 === 0 ? 'clock_in' : 'clock_out'));

describe('A direct change beside stamped time', () => {
  afterEach(() => {
    setSystemTime();
  });

  test('is refused exactly when it puts work on a stamped minute that carried none before', () => {
    fc.assert(
      fc.property(blocksArbitrary, blocksArbitrary, blocksArbitrary, (before, after, stamped) => {
        const overlapBefore = new Set(sharedMinutes(before, stamped));
        const added = sharedMinutes(after, stamped).some((minute) => !overlapBefore.has(minute));
        expect(adds(before, after, stamped)).toBe(added);
      }),
    );
  });

  test('passes whenever every block stays inside the time it had, whatever is stamped', () => {
    const shrunkArbitrary = blocksArbitrary.chain((before) =>
      fc
        .tuple(...before.map(({ start, end }) => fc.tuple(fc.integer({ min: start, max: end }), fc.nat())))
        .map((draws) => ({
          before,
          after: draws.flatMap(([start, length], index) => {
            const room = (before[index]?.end ?? 0) - start;
            return room > 0 ? [{ start, end: start + 1 + (length % room) }] : [];
          }),
        })),
    );
    fc.assert(
      fc.property(shrunkArbitrary, blocksArbitrary, ({ before, after }, stamped) => {
        expect(adds(before, after, stamped)).toBe(false);
      }),
    );
  });

  test('meets a corrected segment at its corrected times and nowhere else', () => {
    fc.assert(
      fc.property(blocksArbitrary, blocksArbitrary, blocksArbitrary, (after, stamped, corrected) => {
        const effective = corrected.slice(0, stamped.length);
        expect(adds([], after, stamped, correctionsOf(stamped, corrected))).toBe(
          sharedMinutes(after, effective).length > 0,
        );
      }),
    );
  });

  test('reads recorded days as the week does, also today and when the day was out of order before', () => {
    fc.assert(
      fc.property(
        savedDaysArbitrary,
        blocksArbitrary,
        fc.constantFrom(0, 1),
        fc.option(fc.integer({ min: 1, max: 47 }).map((slot) => slot * 30)),
        (saved, drawnStamped, day, nowMinute) => {
          const shift = day * DAY_MINUTES;
          // The day is over, or it is today and nothing lies after now.
          const now = nowMinute === null ? 3 * DAY_MINUTES : shift + nowMinute;
          setSystemTime(at(now));
          const [before, after] = [saved.before, saved.after].map((entries) =>
            entries.filter((entry) => placeOf(entry) <= now),
          );
          if (!before || !after) return;
          const stamped = drawnStamped.filter(({ end }) => shift + end <= now);
          const workedBefore = workedMinutes(before, day, nowMinute ?? 0);
          const workedAfter = workedMinutes(after, day, nowMinute ?? 0);
          const isAdded = sharedMinutes(stamped, stamped).some(
            (minute) => workedAfter.has(minute) && !workedBefore.has(minute),
          );
          expect(
            addsWorkOnStampedTime({
              userId: 'person',
              organizationId: 'org',
              window: { fromMs: at(shift), toMs: at(shift + DAY_MINUTES) - 1 },
              before: before.map(letterEntry),
              after: after.map(letterEntry),
              stamped: entriesOf(
                stamped.map(({ start, end }) => ({ start: start + shift, end: end + shift })),
                'stamped',
                true,
              ),
              applications: [],
              now: at(now),
            }),
          ).toBe(isAdded);
        },
      ),
    );
  });

  test('gives every block its corrected and its missed times, also with a new break and today', () => {
    fc.assert(
      fc.property(
        // The moved block, another entered one and a stamped one, in any order; they may touch.
        fc.uniqueArray(slotArbitrary, { minLength: 6, maxLength: 6 }),
        fc.shuffledSubarray([0, 1, 2], { minLength: 3, maxLength: 3 }),
        fc.tuple(boundaryArbitrary, boundaryArbitrary, boundaryArbitrary, boundaryArbitrary),
        fc.oneof(fc.tuple(slotArbitrary, slotArbitrary), fc.constant(null)),
        fc.option(fc.tuple(slotArbitrary, slotArbitrary)),
        fc.boolean(),
        (slots, order, [movedStart, movedEnd, otherStart, otherEnd], drawnTimes, newBreak, isToday) => {
          const sorted = slots.toSorted((left, right) => left - right);
          const [moved, other, stamped] = order.map((place) => ({
            start: sorted[place * 2] ?? 0,
            end: sorted[place * 2 + 1] ?? 0,
          }));
          if (!moved || !other || !stamped) return;
          const movedBefore = recordedBlock('moved', moved, movedStart, movedEnd);
          const otherBlock = recordedBlock('other', other, otherStart, otherEnd);
          const [newStart, newEnd] = drawnTimes ?? [moved.start, moved.end];
          const movedAfter = !drawnTimes
            ? movedBefore.entries
            : movedBefore.entries.map((entry) => ({
                ...entry,
                timestamp: new Date(at(entry.entryType === 'clock_in' ? newStart : newEnd)).toISOString(),
              }));
          // The day rules keep recorded entries in order, before and after.
          fc.pre(
            [movedBefore.entries, movedAfter].every((entries) =>
              isInOrder([...entries, ...otherBlock.entries]),
            ),
          );

          // A corrected or missed time stays where the correction put it.
          const start = movedStart.kind === 'recorded' ? newStart : moved.start;
          const end = movedEnd.kind === 'recorded' ? newEnd : moved.end;
          const now = isToday ? DAY_MINUTES - 1 : DAY_MINUTES * 2;
          fc.pre([...slots, ...(drawnTimes ?? [])].every((minute) => minute <= now));
          setSystemTime(at(now));
          // A start past the block's own end is open work, when it is today's last entered time. The
          // other block counts as entered once one of its times was.
          const isLast = start >= other.end || otherBlock.entries.length === 0;
          const isOpen = isToday && start >= end && isLast;
          const effective: Block[] = [{ start, end: isOpen ? now : end }];
          const breakEntries: TimeEntry[] = [];
          if (newBreak) {
            const [breakStart, breakEnd] = newBreak;
            const instants = movedAfter.map(({ timestamp }) => Date.parse(timestamp));
            fc.pre(
              movedAfter.length === 2 &&
                Math.min(...instants) < at(breakStart) &&
                at(breakEnd) < Math.max(...instants) &&
                start < breakStart &&
                breakStart < breakEnd &&
                breakEnd < end,
            );
            breakEntries.push(
              recordedEntry('new-start', 'break_start', at(breakStart)),
              recordedEntry('new-end', 'break_end', at(breakEnd)),
            );
            effective.splice(0, 1, { start, end: breakStart }, { start: breakEnd, end });
          }
          // Time the block already had stays allowed.
          const had = new Set(sharedMinutes([moved], [moved]));
          const taken = sharedMinutes(effective, [other, stamped]).filter((minute) => !had.has(minute));
          expect(
            addsWorkOnStampedTime({
              userId: 'person',
              organizationId: 'org',
              window: WINDOW,
              before: [...movedBefore.entries, ...otherBlock.entries],
              after: [...movedAfter, ...breakEntries, ...otherBlock.entries],
              stamped: entriesOf([stamped], 'stamped', true),
              applications: [...movedBefore.corrections, ...otherBlock.corrections],
              now: at(now),
            }),
          ).toBe(taken.length > 0);
        },
      ),
    );
  });
});
