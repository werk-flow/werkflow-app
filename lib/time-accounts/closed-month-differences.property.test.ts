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
type Day = { stored: Minutes; now: Minutes; employed: boolean };

const minutes: fc.Arbitrary<Minutes> = fc.constantFrom(
  { target: 0, vacation: 0, sickness: 0 },
  { target: 480, vacation: 0, sickness: 0 },
  { target: 240, vacation: 240, sickness: 0 },
  { target: 0, vacation: 0, sickness: 480 },
);
const day: fc.Arbitrary<Day> = fc.oneof(
  minutes.map((same) => ({ stored: same, now: same, employed: true })),
  fc.record({ stored: minutes, now: minutes, employed: fc.boolean() }),
);
const month = fc.record({
  days: fc.array(day, { minLength: DATES.length, maxLength: DATES.length }),
  hasResult: fc.boolean(),
  changes: fc.array(
    fc.record({
      cause: fc.constantFrom(...CAUSES),
      from: fc.nat(DATES.length - 1),
      length: fc.option(fc.nat(DATES.length)),
    }),
    { minLength: 1, maxLength: 4 },
  ),
});

let days: Day[] = [];
if (ownProcess) {
  mock.module('@/lib/personnel/school-day-server', () => ({
    loadSchoolDaySpansByRecord: async () => new Map(),
  }));
  mock.module('./period-targets', () => ({
    readCurrentTargets: async () =>
      new Map([
        [
          WORKER,
          {
            resolvedTargets: days.map(({ employed }) => ({
              outsideEmployment: employed ? null : 'after_exit',
            })),
            dailyTargets: days.map(({ now }, index) => ({
              localDate: DATES[index],
              targetMinutes: now.target,
              vacationMinutes: now.vacation,
              sicknessMinutes: now.sickness,
            })),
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
        // A person the month left out has no stored minutes on any day.
        days = drawn.days.map((drawnDay) =>
          drawn.hasResult ? drawnDay : { ...drawnDay, stored: { target: 0, vacation: 0, sickness: 0 } },
        );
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
            'rpc:read_changes_after_close': changes.map(({ cause, from, until }) => ({
              period_start_date: JUNE.start,
              employee_record_id: WORKER,
              cause,
              change: { start_date: DATES[from], end_date: DATES[until] ?? null },
            })),
            'rpc:read_closed_month_days': drawn.hasResult
              ? [
                  {
                    period_start_date: JUNE.start,
                    employee_record_id: WORKER,
                    days: DATES,
                    target_minutes: days.map(({ stored }) => stored.target),
                    vacation_minutes: days.map(({ stored }) => stored.vacation),
                    sickness_minutes: days.map(({ stored }) => stored.sickness),
                  },
                ]
              : [],
          },
        );
        const found = await readMonthDifferences(createSupabaseAdminClient(), PERIOD_ORGANIZATION, [JUNE]);
        const named = found.get(JUNE.start)?.[0]?.causes ?? [];

        for (const cause of CAUSES) {
          const expected = days.map(({ stored, now, employed }, index) => {
            const differs =
              stored.target !== now.target ||
              stored.vacation !== now.vacation ||
              stored.sickness !== now.sickness;
            const wasChanged = changes.some(
              (change) => change.cause === cause && change.from <= index && index <= change.until,
            );
            // Outside the employment, or without a result, only its dates explain a day.
            const mayExplain =
              cause === 'employment' ? !employed || isEmpty(stored) : employed && drawn.hasResult;
            return differs && wasChanged && mayExplain;
          });
          const spans = (named.find((entry) => entry.cause === cause)?.ranges ?? []).map(
            ({ start, end }) => [DATES.indexOf(start), DATES.indexOf(end)] as const,
          );
          // Every span begins and ends on a day it is about, and spans only free days between.
          for (const [start, end] of spans) {
            expect([expected[start], expected[end], start <= end]).toEqual([true, true, true]);
            for (const [index, inside] of days.entries())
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
                days.some(
                  ({ stored, now }, between) =>
                    before[1] < between && between < start && !(isEmpty(stored) && isEmpty(now)),
                ),
              ).toBe(true);
          }
        }
      }),
    );
  });
