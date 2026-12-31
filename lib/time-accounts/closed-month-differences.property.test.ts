import { expect, mock, test } from 'bun:test';
import fc from 'fast-check';
import {
  inOwnPeriodProcess,
  monthDatesOf,
  PERIOD_ORGANIZATION,
  seedPeriodWorld,
} from '@/lib/testing/fixtures/period-preparation-world';
import { berlinMonth } from '@/lib/testing/time-account-arbitraries';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Closed periods": the hint names a day only when its minutes would differ now and something
// changed on it, it names every such day, and its spans swallow no day the month counted right.

const ownProcess = inOwnPeriodProcess(import.meta.path);

const WORKER = 'worker';
const JUNE = berlinMonth(2026, 6);
const DATES = monthDatesOf(JUNE);
const CAUSES = ['absence', 'schedule', 'employment'] as const;

type Minutes = { target: number; vacation: number; sickness: number };
type Side = { employed: boolean; sick: boolean };
/** A day at the close and today; on a day off nobody owes time. */
type Day = { off: boolean; then: Side; now: Side };

const NONE: Minutes = { target: 0, vacation: 0, sickness: 0 };
/** A month closed before werk-flow/werkflow-planning#1535 counted a sickness on a day off with its planned minutes. */
const minutesOf = (planned: number, off: boolean, { employed, sick }: Side, before1535 = false): Minutes => {
  if (!employed) return NONE;
  if (sick) return { ...NONE, sickness: off && !before1535 ? 0 : planned };
  return { ...NONE, target: off ? 0 : planned };
};

const side: fc.Arbitrary<Side> = fc.record({ employed: fc.boolean(), sick: fc.boolean() });
const off = fc.boolean();
const day: fc.Arbitrary<Day> = fc.oneof(
  fc.record({ off, both: side }).map(({ both, ...rest }) => ({ ...rest, then: both, now: both })),
  fc.record({ off, then: side, now: side }),
);
const week = fc.array(fc.constantFrom(0, 360, 480), { minLength: 7, maxLength: 7 });
const month = fc.record({
  days: fc.array(day, { minLength: DATES.length, maxLength: DATES.length }),
  hasResult: fc.boolean(),
  closedBefore1535: fc.boolean(),
  /** The Wochenplan at the close and today. */
  weeks: fc.oneof(
    week.map((both) => [both, both] as const),
    fc.tuple(week, week),
  ),
  changes: fc.array(
    fc.record({
      cause: fc.constantFrom('absence', 'employment'),
      from: fc.nat(DATES.length - 1),
      length: fc.option(fc.nat(DATES.length)),
    }),
    { minLength: 1, maxLength: 4 },
  ),
});

/** Minutes of a date under a week from Monday; June 2026 begins on a Monday. */
const plannedOn = (minutes: readonly number[], index: number): number => minutes[index % 7] ?? 0;

let days: Day[] = [];
let weekNow: readonly number[] = [];
if (ownProcess) {
  mock.module('./period-targets', () => ({
    readCurrentTargets: async () =>
      new Map([
        [
          WORKER,
          {
            resolvedTargets: days.map(({ off: isOff, now }, index) => ({
              isHoliday: false,
              isClosureDay: isOff,
              outsideEmployment: now.employed ? null : 'after_exit',
              baseTargetMinutes: now.employed ? plannedOn(weekNow, index) : 0,
            })),
            dailyTargets: days.map(({ off: isOff, now }, index) => {
              const planned = plannedOn(weekNow, index);
              const { target, vacation, sickness } = minutesOf(planned, isOff, now);
              return {
                localDate: DATES[index],
                targetMinutes: target,
                vacationMinutes: vacation,
                sicknessMinutes: sickness,
                absence: now.employed && now.sick && planned > 0 ? 'sickness' : null,
              };
            }),
            schedules: [{ id: 'plan', validFrom: JUNE.start, dayMinutes: weekNow }],
            plannedDay: ([plan]: Array<{ dayMinutes: number[] }>, date: string) => {
              const index = DATES.indexOf(date);
              const planned = plannedOn(plan?.dayMinutes ?? [], index);
              return { baseTargetMinutes: planned, targetMinutes: days[index]?.off ? 0 : planned };
            },
          },
        ],
      ]),
  }));
}
const { readMonthDifferences } = await import('./closed-month-differences');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');

const isEmpty = ({ target, vacation, sickness }: Minutes) => target + vacation + sickness === 0;

if (ownProcess)
  test('the spans of a cause hold exactly the days that differ and that it changed', async () => {
    await fc.assert(
      fc.asyncProperty(month, async (drawn) => {
        days = drawn.days;
        const [weekThen] = drawn.weeks;
        weekNow = drawn.weeks[1];
        const before1535 = drawn.hasResult && drawn.closedBefore1535;
        const minutes = days.map(({ off: isOff, then, now }, index) => ({
          // A person the month left out has no stored minutes on any day.
          stored: drawn.hasResult ? minutesOf(plannedOn(weekThen, index), isOff, then, before1535) : NONE,
          now: minutesOf(plannedOn(weekNow, index), isOff, now),
          // What the month would hold today by the rule it was closed with.
          nowByItsRule: minutesOf(plannedOn(weekNow, index), isOff, now, before1535),
        }));
        const version = (day_minutes: readonly number[]) => ({ valid_from: JUNE.start, day_minutes });
        const changes = drawn.changes.map(({ cause, from, length }) => ({
          cause,
          from,
          until: length === null ? DATES.length : from + length,
        }));
        seedPeriodWorld(
          {
            month: JUNE,
            employees: [],
            defaultVersionStarts: [],
            employeePolicyVersionStarts: { 'policy-own-1': [], 'policy-own-2': [] },
          },
          {
            'rpc:read_changes_after_close': [
              ...changes.map(({ cause, from, until }) => ({
                cause,
                change: { start_date: DATES[from], end_date: DATES[until] ?? null },
              })),
              {
                cause: 'schedule',
                change: { schedule_id: 'plan', before: version(weekThen), after: version(weekNow) },
              },
            ].map((late) => ({ period_start_date: JUNE.start, employee_record_id: WORKER, ...late })),
            'rpc:read_closed_month_days': drawn.hasResult
              ? [
                  {
                    period_start_date: JUNE.start,
                    employee_record_id: WORKER,
                    days: DATES,
                    target_minutes: minutes.map(({ stored }) => stored.target),
                    vacation_minutes: minutes.map(({ stored }) => stored.vacation),
                    sickness_minutes: minutes.map(({ stored }) => stored.sickness),
                  },
                ]
              : [],
          },
        );
        const found = await readMonthDifferences(createSupabaseAdminClient(), PERIOD_ORGANIZATION, [JUNE]);
        const named = found.get(JUNE.start)?.[0]?.causes ?? [];

        for (const cause of CAUSES) {
          const expected = days.map(({ off: isOff, then, now }, index) => {
            const wasChanged = changes.some(
              (change) => change.cause === cause && change.from <= index && index <= change.until,
            );
            // Outside the employment, or without a result, only its dates explain a day.
            const counted = now.employed && drawn.hasResult;
            const before = plannedOn(weekThen, index);
            const explains = {
              absence: counted && wasChanged,
              schedule: counted && before !== plannedOn(weekNow, index),
              // Who owed nothing on a day at the close loses none by not having been employed on it.
              employment: wasChanged && (!counted || (!then.employed && before > 0 && !isOff)),
            };
            // The rule for days off is no change by itself, and closing again would apply it.
            const { stored, now: today, nowByItsRule } = minutes[index] ?? {};
            const differs = !Bun.deepEquals(stored, today) && !Bun.deepEquals(stored, nowByItsRule);
            return explains[cause] && differs;
          });
          const spans = (named.find((entry) => entry.cause === cause)?.ranges ?? []).map(
            ({ start, end }) => [DATES.indexOf(start), DATES.indexOf(end)] as const,
          );
          // Every span begins and ends on a day it is about, and spans only free days between.
          for (const [start, end] of spans) {
            expect([expected[start], expected[end], start <= end]).toEqual([true, true, true]);
            for (const [index, inside] of minutes.entries())
              if (start <= index && index <= end && !expected[index])
                expect([inside.stored, inside.now].every(isEmpty)).toBe(true);
          }
          const covered = (index: number) => spans.filter(([start, end]) => start <= index && index <= end);
          expect(expected.map((isExpected, index) => !isExpected || covered(index).length === 1)).toEqual(
            expected.map(() => true),
          );
          // Two spans are two because a day with minutes that is not named lies between them.
          for (const [index, [start]] of spans.entries()) {
            const before = spans[index - 1];
            if (before)
              expect(
                minutes.some(
                  ({ stored, now }, between) =>
                    before[1] < between && between < start && !(isEmpty(stored) && isEmpty(now)),
                ),
              ).toBe(true);
          }
        }
      }),
    );
  });
