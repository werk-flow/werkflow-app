import fc from 'fast-check';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import { MINUTE_MS, correctionFact } from '@/lib/testing/time-correction-arbitraries';
import type { TimeCorrectionFact } from '@/lib/time-corrections/types';
import { createActivitySelection } from '@/lib/time-tracking/segments';

type FactType = TimeCorrectionFact['entryType'];

/** A Berlin day of the past: no view counts an entry that lies in the future. */
export const pastDateArbitrary = berlinDateArbitrary.filter((localDate) => localDate < '2026-01-01');
export const activityMinutesArbitrary = fc.integer({ min: 1, max: 120 });

/** What a fact may be followed by: time starts, pauses, goes on and ends. */
const FOLLOWERS = {
  clock_in: ['break_start', 'clock_out'],
  break_start: ['break_end', 'clock_out'],
  break_end: ['break_start', 'clock_out'],
  clock_out: ['clock_in'],
} as const satisfies Record<FactType, readonly FactType[]>;
/** A start that carries a break also ends at a break end or at the day's next start. */
const BREAK_FOLLOWERS = ['break_start', 'break_end', 'clock_in', 'clock_out'] as const;

/** A fact that starts or continues time and carries the activity "break". */
export const breakActivity = {
  activityKind: 'break',
  activity: createActivitySelection('break'),
} as const satisfies Partial<TimeCorrectionFact>;
/** A fact that starts or continues travel, which is work under another name. */
export const travelActivity = {
  activityKind: 'travel',
  activity: createActivitySelection('travel'),
} as const satisfies Partial<TimeCorrectionFact>;
const activityArbitrary = fc.constantFrom<Partial<TimeCorrectionFact>[]>(
  breakActivity,
  breakActivity,
  travelActivity,
  {},
);

const goesOnInBreak = (fact: TimeCorrectionFact | undefined): boolean =>
  fact?.activityKind === 'break' && (fact.entryType === 'clock_in' || fact.entryType === 'break_end');

/**
 * Time of one day from 00:00 on, closed or still open, each fact that starts or continues time
 * carrying work, travel or a break: days that start or end in such a break and several in a row included.
 */
function dayFactsArbitrary(openArbitrary: fc.Arbitrary<boolean>): fc.Arbitrary<TimeCorrectionFact[]> {
  return fc
    .tuple(
      pastDateArbitrary,
      fc.array(
        fc.record({ pick: fc.nat(), minutes: activityMinutesArbitrary, activity: activityArbitrary }),
        { minLength: 2, maxLength: 9 },
      ),
      openArbitrary,
    )
    .map(([localDate, draws, open]) => {
      let instant = berlinMidnightMs(localDate);
      const facts: TimeCorrectionFact[] = [];
      const add = (entryType: FactType, activity: Partial<TimeCorrectionFact>) =>
        facts.push(
          correctionFact(
            `fact-${facts.length}`,
            entryType,
            instant,
            entryType === 'break_start' ? breakActivity : activity,
          ),
        );
      for (const { pick, minutes, activity } of draws) {
        const last = facts.at(-1);
        const followers = goesOnInBreak(last) ? BREAK_FOLLOWERS : FOLLOWERS[last?.entryType ?? 'clock_out'];
        add(followers[pick % followers.length] ?? 'clock_in', activity);
        instant += minutes * MINUTE_MS;
      }
      if (!open && facts.at(-1)?.entryType !== 'clock_out') add('clock_out', {});
      return facts;
    });
}

export const breakActivityFactsArbitrary = dayFactsArbitrary(fc.boolean());
export const closedBreakActivityFactsArbitrary = dayFactsArbitrary(fc.constant(false));
