import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { MINUTE_MS, correctionFact, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import type { TimeEntry } from '@/lib/time-tracking/types';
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

describe('A direct change beside stamped time', () => {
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

  test('meets another entered block whole when a correction stores only one of its times', () => {
    const minuteArbitrary = fc.integer({ min: 0, max: DAY_MINUTES - 1 });
    fc.assert(
      fc.property(
        fc.uniqueArray(minuteArbitrary, { minLength: 3, maxLength: 3 }),
        fc.uniqueArray(minuteArbitrary, { minLength: 2, maxLength: 2 }),
        fc.boolean(),
        (otherDraw, changedDraw, movesStart) => {
          const [first = 0, second = 0, third = 0] = otherDraw.toSorted((left, right) => left - right);
          const [start = 0, end = 0] = changedDraw.toSorted((left, right) => left - right);
          // The correction moves one time outward, and the day rules keep the changed block off
          // the recorded times.
          const other = movesStart ? { start: second, end: third } : { start: first, end: second };
          const effective = { start: first, end: third };
          fc.pre(end < other.start || other.end < start);
          const entered = entriesOf([other], 'other');
          const correction: TimeCorrectionApplicationProjection = {
            applicationId: 'one-boundary',
            requestId: 'one-boundary',
            appliedAt: '2026-07-16T10:00:00Z',
            appliedBy: 'reviewer',
            sourceFingerprint: '',
            sources: [
              { kind: 'legacy_entry', id: `other-0-${movesStart ? 'clock_in' : 'clock_out'}`, version: 'v1' },
            ],
            snapshot: {
              schemaVersion: 1,
              facts: [
                movesStart
                  ? correctionFact('fact', 'clock_in', at(first))
                  : correctionFact('fact', 'clock_out', at(third)),
              ],
            },
          };
          expect(
            addsWorkOnStampedTime({
              userId: 'person',
              organizationId: 'org',
              window: WINDOW,
              before: entered,
              after: [...entered, ...entriesOf([{ start, end }], 'entered')],
              stamped: [],
              applications: [correction],
              now: at(DAY_MINUTES * 2),
            }),
          ).toBe(sharedMinutes([{ start, end }], [effective]).length > 0);
        },
      ),
    );
  });
});
