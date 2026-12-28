import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { formatBerlinLocalDate } from './berlin';
import { berlinDateArbitrary, berlinMidnightMs } from './fixtures/berlin-arbitraries';
import { WORKING } from './fixtures/clock-state';
import { todayTotalMs } from './today-total';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md, "The
// clock on the phone": the total counts today only, however long the activity runs or the phone had no signal.

const MINUTE_MS = 60_000;

test('the total is what today held at the last read, and what ran since the later of start and midnight', () => {
  fc.assert(
    fc.property(
      fc.record({
        date: berlinDateArbitrary,
        startMinute: fc.integer({ min: 0, max: 1439 }),
        readAfter: fc.integer({ min: 0, max: 900 }),
        shownAfter: fc.integer({ min: 0, max: 2000 }),
        earlier: fc.integer({ min: 0, max: 300 }),
      }),
      ({ date, startMinute, readAfter, shownAfter, earlier }) => {
        const start = berlinMidnightMs(date) + startMinute * MINUTE_MS;
        const read = start + readAfter * MINUTE_MS;
        const now = read + shownAfter * MINUTE_MS;
        const clock = {
          ...WORKING,
          todayMinutes: earlier,
          statusStartedAt: new Date(start).toISOString(),
          fetchedAt: new Date(read).toISOString(),
        };
        const today = formatBerlinLocalDate(new Date(now));
        const held = formatBerlinLocalDate(new Date(read)) === today ? earlier * MINUTE_MS : 0;
        expect(todayTotalMs(clock, new Date(now))).toBe(
          held + now - Math.max(start, berlinMidnightMs(today)),
        );
      },
    ),
  );
});
