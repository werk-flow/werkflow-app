import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { RealtimeChangeEvent } from '@/lib/realtime/events';
import { createSaveEchoes, type SaveEcho } from '@/lib/realtime/save-echoes';
import { reviewSaveEcho } from './review-save-echo';

// Property tests (docs/technical/testing.md, "Property tests"). The rule comes from
// docs/technical/realtime-and-caching.md, client freshness contract rule 8: the read after a
// review covers the review's own echo and nothing else. One UPDATE writes the reviewed entries in
// no promised order, and other writers' events interleave with the echo.

const SAVE_COMMIT = '2026-12-18T23:42:10.899Z';
const OTHER_COMMIT = '2026-12-18T23:42:10.910Z';

/** The review's stamp, 23:42:10.899120 UTC, in each notation Realtime or PostgREST may use. */
const STAMP_NOTATIONS = [
  '2026-12-18T23:42:10.89912+00:00',
  '2026-12-18T23:42:10.899120+00:00',
  '2026-12-19T00:42:10.89912+01:00',
  '2026-12-18T23:42:10.89912Z',
] as const;
/** Other transactions: one microsecond, one millisecond and one second away. */
const OTHER_STAMPS = [
  '2026-12-18T23:42:10.899121+00:00',
  '2026-12-18T23:42:10.90012+00:00',
  '2026-12-18T23:42:11.89912+00:00',
] as const;

type Arrival = { event: RealtimeChangeEvent; own: boolean };

const entryUpdate = (id: string, updatedAt: string, commitTimestamp: string): RealtimeChangeEvent => ({
  table: 'time_entries',
  eventType: 'UPDATE',
  new: { id, status: 'approved', updated_at: updatedAt },
  old: { id },
  commitTimestamp,
});

const reviewArbitrary = fc.integer({ min: 1, max: 6 }).chain((count) => {
  const reviewed = Array.from({ length: count }, (_, index) => `reviewed-${index}`);
  const own = reviewed.map((id) =>
    fc
      .constantFrom(...STAMP_NOTATIONS)
      .map((notation) => ({ event: entryUpdate(id, notation, SAVE_COMMIT), own: true })),
  );
  const foreign: fc.Arbitrary<Arrival> = fc.oneof(
    // A colleague's approval of another entry in the same transaction millisecond.
    fc
      .constantFrom(...STAMP_NOTATIONS, ...OTHER_STAMPS)
      .map((stamp) => ({ event: entryUpdate('colleague-entry', stamp, SAVE_COMMIT), own: false })),
    // A later change to a reviewed entry: another stamp and another commit.
    fc
      .tuple(fc.constantFrom(...reviewed), fc.constantFrom(...OTHER_STAMPS))
      .map(([id, stamp]) => ({ event: entryUpdate(id, stamp, OTHER_COMMIT), own: false })),
    // Another table's row in the same commit.
    fc.constant<Arrival>({
      event: {
        table: 'jobs',
        eventType: 'UPDATE',
        new: { id: 'reviewed-0' },
        old: null,
        commitTimestamp: SAVE_COMMIT,
      },
      own: false,
    }),
  );
  return fc.record({
    reviewed: fc.constant(reviewed),
    stamped: fc.constantFrom(...reviewed),
    arrivals: fc
      .tuple(fc.tuple(...own), fc.array(foreign, { maxLength: 6 }))
      .chain(([ownArrivals, foreignArrivals]) => {
        const all = [...ownArrivals, ...foreignArrivals];
        return fc.shuffledSubarray(all, { minLength: all.length, maxLength: all.length });
      }),
  });
});

describe("a review's echo, in any arrival order", () => {
  test('is named once, covers every reviewed entry and no other event', () => {
    fc.assert(
      fc.property(reviewArbitrary, ({ reviewed, stamped, arrivals }) => {
        const echo = reviewSaveEcho(reviewed, { entryId: stamped, updatedAt: STAMP_NOTATIONS[0] });
        let namings = 0;
        const counted: SaveEcho = {
          names: (event) => {
            const named = echo.names(event);
            if (named) namings += 1;
            return named;
          },
          wrote: echo.wrote,
        };
        const echoes = createSaveEchoes();
        echoes.expect(counted, 0);
        const covered = arrivals.map((arrival) => echoes.covers(arrival.event, 600));
        expect(namings).toBe(1);
        expect(covered).toEqual(arrivals.map((arrival) => arrival.own));
      }),
    );
  });
});
