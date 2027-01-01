import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { addLocalDays } from '@werkflow/domain/berlin';
import { berlinMidnightMs, berlinOffsetMinutes } from '@werkflow/domain/fixtures/berlin-arbitraries';
import {
  activityIntervalsAround,
  berlinMonth,
  type BerlinMonth,
  policyArbitrary,
  yearMonthArbitrary,
} from '@/lib/testing/time-account-arbitraries';
import { calculateEmployeePeriod, roundSecondsToMinutes } from './calculation';
import type {
  DailyTargetInput,
  EmployeePeriodCalculationInput,
  TimeAccountPolicy,
  TimeActivityInterval,
  TimeCreditRule,
} from './types';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Accounts, periods and export": credit rules weight an activity and never change recorded
// minutes; a day follows its own policy version; a period is one Berlin calendar month; the
// balance is the opening balance plus credited time minus the target, plus the account events.

const SECOND_MS = 1_000;
const DAY_MS = 86_400_000;

/** The Berlin date of an instant by the EU rule. */
function oracleDate(instant: number): string {
  return new Date(instant + berlinOffsetMinutes(instant) * 60_000).toISOString().slice(0, 10);
}

const dayAfter = (localDate: string): string =>
  new Date(Date.parse(`${localDate}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

/** Every calendar date from one to another, both included. */
function datesFrom(first: string, last: string): string[] {
  const dates: string[] = [];
  for (let date = first; date <= last; date = dayAfter(date)) dates.push(date);
  return dates;
}

/** The recorded seconds of each Berlin date, cut at the midnights the EU rule gives. */
function secondsPerDate(intervals: readonly TimeActivityInterval[]): Map<string, number> {
  const seconds = new Map<string, number>();
  for (const interval of intervals) {
    const start = Date.parse(interval.startedAt);
    const end = Date.parse(interval.endedAt);
    for (let date = oracleDate(start); berlinMidnightMs(date) < end; date = dayAfter(date)) {
      const share = Math.min(end, berlinMidnightMs(dayAfter(date))) - Math.max(start, berlinMidnightMs(date));
      seconds.set(date, (seconds.get(date) ?? 0) + share / SECOND_MS);
    }
  }
  return seconds;
}

/** The recorded seconds between two instants. */
function secondsBetween(intervals: readonly TimeActivityInterval[], from: number, to: number): number {
  return intervals.reduce(
    (total, interval) =>
      total +
      Math.max(
        0,
        Math.min(to, Date.parse(interval.endedAt)) - Math.max(from, Date.parse(interval.startedAt)),
      ) /
        SECOND_MS,
    0,
  );
}

/**
 * The credit of an interval: standby by the organization's standby rule, which counts none
 * without a switch (on site always counts), every other activity by its policy rule.
 */
function percentageFor(policy: TimeAccountPolicy, interval: TimeActivityInterval): number | undefined {
  if (interval.activityKind === 'standby') return interval.standbyContext === 'on_site' ? 100 : 0;
  const matches = (rule: TimeCreditRule): boolean =>
    rule.activityKind === interval.activityKind &&
    (rule.activityKind !== 'travel' ||
      (rule.travelRoute === interval.travelRoute && rule.travelRole === interval.travelRole));
  return policy.creditRules.find(matches)?.percentage;
}

function input(
  period: { start: string; end: string },
  overrides: Partial<EmployeePeriodCalculationInput> & Pick<EmployeePeriodCalculationInput, 'policy'>,
): EmployeePeriodCalculationInput {
  return {
    employeeRecordId: 'record-1',
    periodStart: period.start,
    periodEnd: period.end,
    accountOpenedOn: period.start,
    previousBalanceMinutes: 0,
    activityIntervals: [],
    dailyTargets: [],
    accountEvents: [],
    publicHolidayDates: new Set(),
    standbyRules: [],
    ...overrides,
  };
}

/** Two consecutive months and activities around the turn between them. */
const monthTurnArbitrary = yearMonthArbitrary.chain(({ year, month }) => {
  const first = berlinMonth(year, month);
  const second = berlinMonth(year, month + 1);
  return fc.record({
    first: fc.constant(first),
    second: fc.constant(second),
    intervals: activityIntervalsAround(berlinMidnightMs(second.start)),
    policy: policyArbitrary,
  });
});

/** A policy without supplement rules, for properties that read no supplement. */
const creditOnly = (policy: TimeAccountPolicy): TimeAccountPolicy => ({ ...policy, supplementRules: [] });

/** The same policy with every supplement rule and a night window on. */
const allSupplements = (policy: TimeAccountPolicy): TimeAccountPolicy => ({
  ...policy,
  supplementRules: policy.supplementRules.map((rule) => ({ ...rule, enabled: true })),
  nightWindow: policy.nightWindow ?? { start: '22:00', end: '06:00' },
});

const targetsArbitrary = (months: readonly BerlinMonth[]): fc.Arbitrary<DailyTargetInput[]> => {
  const dates = months.flatMap((month) => datesFrom(month.start, month.end));
  // One target per weekday position keeps the draw small; a month still mixes them.
  return fc
    .array(
      fc.record({
        target: fc.integer({ min: 0, max: 600 }),
        vacation: fc.integer({ min: 0, max: 600 }),
        sickness: fc.integer({ min: 0, max: 600 }),
      }),
      { minLength: 7, maxLength: 7 },
    )
    .map((minutes) =>
      dates.map((localDate, index) => ({
        localDate,
        targetMinutes: minutes[index % 7]?.target ?? 0,
        source: 'schedule' as const,
        vacationMinutes: minutes[index % 7]?.vacation ?? 0,
        sicknessMinutes: minutes[index % 7]?.sickness ?? 0,
        schoolMinutes: 0,
      })),
    );
};

const accountEventsArbitrary = (months: readonly BerlinMonth[]) => {
  const dates = months.flatMap((month) => datesFrom(month.start, month.end));
  return fc.array(
    fc.record({
      id: fc.uuid(),
      kind: fc.constantFrom(
        'opening_balance' as const,
        'manual_adjustment' as const,
        'expiry' as const,
        'payout' as const,
      ),
      effectiveDate: fc.constantFrom(...dates),
      minutes: fc.integer({ min: -6_000, max: 6_000 }),
    }),
    { maxLength: 6 },
  );
};

describe('Rounding recorded seconds to minutes', () => {
  test('gives the nearest whole minute, a half minute up, and the seconds it moved', () => {
    fc.assert(
      // Recorded time is whole milliseconds, credited at 0, 50 or 100 percent.
      fc.property(fc.integer({ min: 0, max: 4_000_000_000 }), (halfMilliseconds) => {
        const seconds = halfMilliseconds / 2_000;
        const { minutes, roundingDeltaSeconds } = roundSecondsToMinutes(seconds);
        expect(Number.isInteger(minutes)).toBe(true);
        expect(minutes * 60 - 30).toBeLessThanOrEqual(seconds);
        expect(seconds).toBeLessThan(minutes * 60 + 30);
        expect(roundingDeltaSeconds).toBeCloseTo(minutes * 60 - seconds, 6);
      }),
      { examples: [[59_000], [60_000], [59_999]] },
    );
  });
});

describe('A period calculation', () => {
  test('splits recorded time at Berlin midnights, gives each day to one month, and adds up per month', () => {
    fc.assert(
      fc.property(monthTurnArbitrary, ({ first, second, intervals, policy }) => {
        const calculate = (period: { start: string; end: string }) =>
          calculateEmployeePeriod(input(period, { policy, activityIntervals: intervals }));
        // The drawn activities lie well inside the two months around the turn.
        const both = calculate({ start: first.start, end: second.end });
        const perDate = new Map<string, number>();
        for (const bucket of both.activityBuckets)
          perDate.set(bucket.localDate, (perDate.get(bucket.localDate) ?? 0) + bucket.sourceSeconds);
        const expected = secondsPerDate(intervals);
        expect([...perDate.keys()].sort()).toEqual([...expected.keys()].sort());
        for (const [date, seconds] of expected) expect(perDate.get(date)).toBeCloseTo(seconds, 6);

        const months = [first, second].map((month) => ({ month, result: calculate(month) }));
        for (const { month, result } of months) {
          const seconds = result.activityBuckets.reduce((total, bucket) => total + bucket.sourceSeconds, 0);
          expect(seconds).toBeCloseTo(
            secondsBetween(intervals, berlinMidnightMs(month.start), berlinMidnightMs(month.endExclusive)),
            6,
          );
          for (const bucket of result.activityBuckets)
            expect(bucket.localDate.slice(0, 7)).toBe(month.start.slice(0, 7));
        }
        expect(months.flatMap(({ result }) => result.activityBuckets)).toEqual([...both.activityBuckets]);
        expect(months.flatMap(({ result }) => result.supplementBuckets)).toEqual([...both.supplementBuckets]);
      }),
    );
  });

  test('keeps rounded minutes when a month is split at any Berlin day, including subminute sources', () => {
    fc.assert(
      fc.property(
        yearMonthArbitrary,
        policyArbitrary,
        fc.nat({ max: 30 }),
        fc.array(fc.integer({ min: 1, max: 119 }), { minLength: 2, maxLength: 6 }),
        ({ year, month }, policy, splitDay, seconds) => {
          const period = berlinMonth(year, month);
          const dates = datesFrom(period.start, period.end);
          const split = dates[1 + (splitDay % (dates.length - 1))];
          if (!split) throw new Error('split day lies inside the month');
          // Repeated work sources on both sides force rounding after grouping by day,
          // not once per source or once over the whole requested range.
          const intervals = [0, 1].flatMap((side) =>
            seconds.map((duration, index) => {
              const start = berlinMidnightMs(split) + (side === 0 ? -1 : 1) * (index + 1) * 180_000;
              return {
                sourceId: `${side}-${index}`,
                activityKind: 'work' as const,
                allocationKind: 'unallocated' as const,
                startedAt: new Date(start).toISOString(),
                endedAt: new Date(start + duration * SECOND_MS).toISOString(),
              };
            }),
          );
          intervals.push({
            sourceId: 'over-midnight',
            activityKind: 'work',
            allocationKind: 'unallocated',
            startedAt: new Date(berlinMidnightMs(split) - 29_000).toISOString(),
            endedAt: new Date(berlinMidnightMs(split) + 29_000).toISOString(),
          });
          // Supplement partitioning is covered above. This property isolates the
          // recorded and credited minute rounding from those classifications.
          const calculate = (start: string, end: string) =>
            calculateEmployeePeriod(
              input(
                { start, end },
                {
                  policy: creditOnly(policy),
                  activityIntervals: intervals,
                },
              ),
            );
          const whole = calculate(period.start, period.end);
          const parts = [calculate(period.start, addLocalDays(split, -1)), calculate(split, period.end)];
          for (const key of ['sourceMinutes', 'creditedMinutes', 'periodDeltaMinutes'] as const)
            expect(parts.reduce((sum, part) => sum + part[key], 0)).toBe(whole[key]);
          expect(parts.flatMap((part) => part.activityBuckets)).toEqual([...whole.activityBuckets]);
          const sourceSeconds = seconds.reduce((sum, value) => sum + value, 29);
          const percentage = policy.creditRules.find((rule) => rule.activityKind === 'work')?.percentage;
          if (percentage === undefined) throw new Error('work has a credit rule');
          const expectedSource = Math.floor(sourceSeconds / 60 + 0.5);
          const expectedCredit = Math.floor((sourceSeconds * percentage) / 6_000 + 0.5);
          expect(whole.sourceMinutes).toBe(2 * expectedSource);
          expect(whole.creditedMinutes).toBe(2 * expectedCredit);
          for (const [index, date] of [addLocalDays(split, -1), split].entries()) {
            expect(parts[index]?.activityBuckets).toMatchObject([
              {
                localDate: date,
                sourceMinutes: expectedSource,
                creditedMinutes: expectedCredit,
              },
            ]);
          }
        },
      ),
      {
        examples: [
          [
            { year: 2026, month: 3 },
            {
              id: 'half-work',
              version: 1,
              effectiveFrom: '2000-01-01',
              creditRules: [{ activityKind: 'work', percentage: 50 }],
              supplementRules: [],
              nightWindow: null,
              vacationTreatment: 'paid',
              sicknessTreatment: 'paid',
              warningRules: [],
            },
            0,
            [1, 30],
          ],
        ],
      },
    );
  });

  test('credits 0, 50 or 100 percent by the rule of the activity and never changes recorded minutes', () => {
    fc.assert(
      fc.property(monthTurnArbitrary, policyArbitrary, ({ first, intervals, policy }, otherPolicy) => {
        const [result, other] = [policy, otherPolicy].map((credit) =>
          calculateEmployeePeriod(input(first, { policy: creditOnly(credit), activityIntervals: intervals })),
        );
        if (!result || !other) throw new Error('two calculations expected');
        const recorded = (buckets: typeof result.activityBuckets) =>
          buckets.map(({ localDate, activityKind, sourceSeconds, sourceMinutes, sourceIds }) => ({
            localDate,
            activityKind,
            sourceSeconds,
            sourceMinutes,
            sourceIds,
          }));
        expect(recorded(other.activityBuckets)).toEqual(recorded(result.activityBuckets));
        expect(other.sourceMinutes).toBe(result.sourceMinutes);
        for (const bucket of result.activityBuckets) {
          const source = intervals.find((interval) => interval.sourceId === bucket.sourceIds[0]);
          expect(source && percentageFor(policy, source)).toBe(bucket.percentage);
          expect(bucket.creditedSeconds).toBeCloseTo((bucket.sourceSeconds * bucket.percentage) / 100, 6);
          if (bucket.percentage === 0) expect(bucket.creditedMinutes).toBe(0);
          if (bucket.percentage === 100) expect(bucket.creditedMinutes).toBe(bucket.sourceMinutes);
          expect(Math.abs(bucket.creditedMinutes * 60 - bucket.creditedSeconds)).toBeLessThanOrEqual(30);
        }
      }),
    );
  });

  test('credits each day by the policy version of that day, also for time over midnight', () => {
    fc.assert(
      fc.property(
        monthTurnArbitrary,
        policyArbitrary,
        fc.array(fc.boolean(), { minLength: 70, maxLength: 70 }),
        ({ first, second, intervals, policy }, otherPolicy, choices) => {
          const dates = datesFrom(first.start, second.end);
          const policyByDate = new Map(
            dates.map((date, index) => [date, creditOnly(choices[index] ? otherPolicy : policy)] as const),
          );
          const result = calculateEmployeePeriod(
            input(
              { start: first.start, end: second.end },
              { policy: creditOnly(policy), policyByDate, activityIntervals: intervals },
            ),
          );
          for (const bucket of result.activityBuckets) {
            const source = intervals.find((interval) => interval.sourceId === bucket.sourceIds[0]);
            const dayPolicy = policyByDate.get(bucket.localDate);
            expect(source && dayPolicy && percentageFor(dayPolicy, source)).toBe(bucket.percentage);
          }
        },
      ),
    );
  });

  test('does not depend on the order of the recorded activities', () => {
    fc.assert(
      fc.property(
        monthTurnArbitrary.chain((drawn) =>
          fc.record({
            drawn: fc.constant(drawn),
            shuffled: fc.shuffledSubarray(drawn.intervals, { minLength: drawn.intervals.length }),
          }),
        ),
        ({ drawn: { first, intervals, policy }, shuffled }) => {
          expect(calculateEmployeePeriod(input(first, { policy, activityIntervals: shuffled }))).toEqual(
            calculateEmployeePeriod(input(first, { policy, activityIntervals: intervals })),
          );
        },
      ),
    );
  });
});

describe('The Zeitkonto balance of a period', () => {
  const balanceArbitrary = monthTurnArbitrary.chain((drawn) =>
    fc.record({
      drawn: fc.constant(drawn),
      targets: targetsArbitrary([drawn.first, drawn.second]),
      events: accountEventsArbitrary([drawn.first, drawn.second]),
      opening: fc.integer({ min: -60_000, max: 60_000 }),
      // Public holidays around the turn, where the drawn activities lie.
      holidays: fc.subarray([
        ...datesFrom(drawn.first.start, drawn.first.end).slice(-3),
        ...datesFrom(drawn.second.start, drawn.second.end).slice(0, 7),
      ]),
    }),
  );

  /** The day before the two months, or a day of them; the days around their turn hold the recorded time. */
  const openedOnArbitrary = ({ first, second }: { first: BerlinMonth; second: BerlinMonth }) =>
    fc.oneof(
      fc.constantFrom(addLocalDays(first.start, -1), first.start, first.end, second.start),
      fc.constantFrom(...datesFrom(first.start, second.end)),
    );

  test('is the opening balance plus credited time minus the target from the opening date on plus the events, and opens the next month', () => {
    fc.assert(
      fc.property(
        balanceArbitrary.chain((drawn) =>
          fc.record({ balance: fc.constant(drawn), openedOn: openedOnArbitrary(drawn.drawn) }),
        ),
        ({ balance, openedOn }) => {
          const { targets, events, opening, holidays } = balance;
          const { first, second, intervals, policy } = balance.drawn;
          // The drawn policy keeps its supplement rules: they classify time and credit none.
          const calculate = (period: { start: string; end: string }, previousBalanceMinutes: number) =>
            calculateEmployeePeriod(
              input(period, {
                policy,
                accountOpenedOn: openedOn,
                activityIntervals: intervals,
                dailyTargets: targets,
                accountEvents: events,
                previousBalanceMinutes,
                publicHolidayDates: new Set(holidays),
              }),
            );
          const result = calculate(first, opening);
          const inMonth = (date: string): boolean => date >= first.start && date <= first.end;
          const target = targets
            .filter((day) => inMonth(day.localDate))
            .reduce((sum, day) => sum + day.targetMinutes, 0);
          const eventMinutes = events
            .filter((event) => inMonth(event.effectiveDate))
            .reduce((sum, event) => sum + event.minutes, 0);
          const credited = result.activityBuckets.reduce((sum, bucket) => sum + bucket.creditedMinutes, 0);
          expect(result.sourceMinutes).toBe(
            result.activityBuckets.reduce((sum, bucket) => sum + bucket.sourceMinutes, 0),
          );
          expect(result.vacationMinutes).toBe(
            targets
              .filter((day) => inMonth(day.localDate))
              .reduce((sum, day) => sum + day.vacationMinutes, 0),
          );
          expect(result.sicknessMinutes).toBe(
            targets
              .filter((day) => inMonth(day.localDate))
              .reduce((sum, day) => sum + day.sicknessMinutes, 0),
          );
          expect(result.targetMinutes).toBe(target);
          expect(result.creditedMinutes).toBe(credited);
          // The period stores the opening, the events and the month's change beside the balance.
          expect(result.previousBalanceMinutes).toBe(opening);
          expect(result.accountEventMinutes).toBe(eventMinutes);
          // Days before the account's opening change nothing in it; the totals above still hold them.
          const beforeOpening =
            result.activityBuckets
              .filter((bucket) => bucket.localDate < openedOn)
              .reduce((sum, bucket) => sum + bucket.creditedMinutes, 0) -
            targets
              .filter((day) => inMonth(day.localDate) && day.localDate < openedOn)
              .reduce((sum, day) => sum + day.targetMinutes, 0);
          const change = credited - target - beforeOpening;
          expect(result.periodDeltaMinutes).toBe(change + eventMinutes);
          expect(result.closingBalanceMinutes).toBe(opening + change + eventMinutes);
          expect(result.overtimeCandidateMinutes).toBe(Math.max(0, change));
          expect(calculate(second, result.closingBalanceMinutes).closingBalanceMinutes).toBe(
            calculate({ start: first.start, end: second.end }, opening).closingBalanceMinutes,
          );
        },
      ),
    );
  });

  test('counts night, Sunday and holiday time as classifications only, so they change no credit, overtime or balance', () => {
    fc.assert(
      fc.property(
        balanceArbitrary,
        ({ drawn: { first, second, intervals, policy }, targets, events, opening, holidays }) => {
          // Both months, so every drawn activity lies in the period.
          const period = { start: first.start, end: second.end };
          const [withSupplements, without] = [
            allSupplements(policy),
            { ...creditOnly(policy), nightWindow: null },
          ].map((variant) =>
            calculateEmployeePeriod(
              input(period, {
                policy: variant,
                activityIntervals: intervals,
                dailyTargets: targets,
                accountEvents: events,
                previousBalanceMinutes: opening,
                publicHolidayDates: new Set(holidays),
              }),
            ),
          );
          if (!withSupplements || !without) throw new Error('two calculations expected');
          fc.pre(withSupplements.supplementBuckets.some((bucket) => bucket.minutes > 0));
          expect(without.supplementBuckets).toEqual([]);
          const balance = (result: typeof without) => ({
            activityBuckets: result.activityBuckets,
            creditedMinutes: result.creditedMinutes,
            overtimeCandidateMinutes: result.overtimeCandidateMinutes,
            periodDeltaMinutes: result.periodDeltaMinutes,
            closingBalanceMinutes: result.closingBalanceMinutes,
          });
          expect(balance(withSupplements)).toEqual(balance(without));
        },
      ),
    );
  });

  test('keeps every earlier day and balance unchanged when later time, targets and events arrive', () => {
    fc.assert(
      fc.property(
        balanceArbitrary,
        ({ drawn: { first, second, intervals, policy }, targets, events, opening, holidays }) => {
          const initial = input(first, {
            policy,
            previousBalanceMinutes: opening,
            activityIntervals: intervals,
            dailyTargets: targets,
            accountEvents: events,
            publicHolidayDates: new Set(holidays),
          });
          const future = berlinMidnightMs(second.end);
          const later = calculateEmployeePeriod({
            ...initial,
            activityIntervals: [
              ...intervals,
              {
                sourceId: 'later',
                activityKind: 'work',
                allocationKind: 'unallocated',
                startedAt: new Date(future).toISOString(),
                endedAt: new Date(future + 119_000).toISOString(),
              },
            ],
            dailyTargets: targets.map((day) =>
              day.localDate === second.end ? { ...day, targetMinutes: 480 } : day,
            ),
            accountEvents: [
              ...events,
              { id: 'later', kind: 'manual_adjustment', effectiveDate: second.end, minutes: opening },
            ],
          });
          expect(later).toEqual(calculateEmployeePeriod(initial));
        },
      ),
    );
  });

  test('is unchanged by an adjustment and its cancellation, and by an event of another month', () => {
    fc.assert(
      fc.property(
        balanceArbitrary,
        fc.integer({ min: 1, max: 6_000 }),
        fc.integer({ min: 0, max: 27 }),
        // Recorded time only adds credited minutes, so it stays out of this property.
        ({ drawn: { first, second, policy }, targets, events, opening }, minutes, day) => {
          const calculate = (accountEvents: EmployeePeriodCalculationInput['accountEvents']) =>
            calculateEmployeePeriod(
              input(first, {
                policy,
                dailyTargets: targets,
                accountEvents,
                previousBalanceMinutes: opening,
              }),
            ).closingBalanceMinutes;
          const date = datesFrom(first.start, first.end)[day] ?? first.start;
          const otherDate = datesFrom(second.start, second.end)[day] ?? second.start;
          expect(
            calculate([
              ...events,
              { id: 'adjustment', kind: 'manual_adjustment', effectiveDate: date, minutes },
              { id: 'cancellation', kind: 'manual_adjustment', effectiveDate: date, minutes: -minutes },
              { id: 'next-month', kind: 'payout', effectiveDate: otherDate, minutes: -minutes },
            ]),
          ).toBe(calculate(events));
        },
      ),
    );
  });
});
