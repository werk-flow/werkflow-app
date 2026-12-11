import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { addLocalDays, addLocalMonths, getLocalWeekday } from '@werkflow/domain/berlin';
import { countStandbyAllowance, toStandbyAllowanceRules, type OnCallCoverage } from './standby-allowance';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// „Bereitschaftspauschale“: a gapless rota of one person per shift pays each Monday-to-Sunday
// week exactly once, in the month of its Thursday, whatever weekday and hour the phone changes
// hands and across a month boundary or a DST change; each shift counts once, in the month of its
// start; and every amount is its count times the amount per unit, in whole cents.

const DAY_MS = 86_400_000;
const PEOPLE = ['employee-a', 'employee-b', 'employee-c'];

const rotaArbitrary = fc.record({
  year: fc.integer({ min: 2026, max: 2032 }),
  month: fc.integer({ min: 1, max: 12 }),
  // The rota starts up to two weeks before the first month, at any hour.
  startOffsetHours: fc.integer({ min: 7 * 24, max: 21 * 24 }),
  shiftDays: fc.constantFrom(7, 3, 1),
  people: fc.integer({ min: 1, max: PEOPLE.length }),
  amountCents: fc.integer({ min: 1, max: 1_000_000 }),
});

type Rota = typeof rotaArbitrary extends fc.Arbitrary<infer Value> ? Value : never;

function monthsOf(rota: Rota) {
  const firstStart = `${rota.year}-${String(rota.month).padStart(2, '0')}-01`;
  const secondStart = addLocalMonths(firstStart, 1) ?? '';
  const afterSecond = addLocalMonths(firstStart, 2) ?? '';
  return [
    { start: firstStart, end: addLocalDays(secondStart, -1) },
    { start: secondStart, end: addLocalDays(afterSecond, -1) },
  ] as const;
}

/** Back-to-back shifts of one person each, in turn, from before the first month to after the second. */
function shiftsOf(rota: Rota): OnCallCoverage[] {
  const [first, second] = monthsOf(rota);
  const from = Date.parse(`${first.start}T00:00:00Z`) - rota.startOffsetHours * 3_600_000;
  const until = Date.parse(`${addLocalDays(second.end, 10)}T00:00:00Z`);
  const shifts: OnCallCoverage[] = [];
  for (let start = from, index = 0; start < until; start += rota.shiftDays * DAY_MS, index += 1) {
    shifts.push({
      shiftId: `shift-${index}`,
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(start + rota.shiftDays * DAY_MS).toISOString(),
      memberIds: [PEOPLE[index % rota.people] ?? ''],
    });
  }
  return shifts;
}

function thursdaysIn(month: { start: string; end: string }): number {
  let count = 0;
  for (let date = month.start; date <= month.end; date = addLocalDays(date, 1))
    if (getLocalWeekday(date) === 3) count += 1;
  return count;
}

const rulesOf = (unit: 'week' | 'shift', amountCents: number) =>
  toStandbyAllowanceRules([
    {
      id: 'rule',
      effective_from: '2020-01-01',
      amount_cents: amountCents,
      unit,
      recorded_at: '2020-01-01T08:00:00Z',
    },
  ]);

const total = (counts: ReturnType<typeof countStandbyAllowance>) =>
  counts.reduce((sum, count) => sum + count.count, 0);

describe('The Bereitschaftspauschale of a gapless rota', () => {
  test('pays each week exactly once, in the month of its Thursday', () => {
    fc.assert(
      fc.property(rotaArbitrary, (rota) => {
        const shifts = shiftsOf(rota);
        const rules = rulesOf('week', rota.amountCents);
        for (const month of monthsOf(rota)) {
          const counts = countStandbyAllowance({
            rules,
            shifts,
            periodStartDate: month.start,
            periodEndDate: month.end,
          });
          expect(total(counts)).toBe(thursdaysIn(month));
          for (const count of counts) expect(count.amountCents).toBe(count.count * rota.amountCents);
        }
      }),
    );
  });

  test('pays each shift exactly once, in the month of its Berlin start date', () => {
    fc.assert(
      fc.property(rotaArbitrary, (rota) => {
        const shifts = shiftsOf(rota);
        const rules = rulesOf('shift', rota.amountCents);
        const months = monthsOf(rota);
        const counted = months.map((month) =>
          total(
            countStandbyAllowance({ rules, shifts, periodStartDate: month.start, periodEndDate: month.end }),
          ),
        );
        const startingIn = months.map(
          (month) =>
            shifts.filter((shift) => {
              const startDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(
                new Date(shift.startsAt),
              );
              return startDate >= month.start && startDate <= month.end;
            }).length,
        );
        expect(counted).toEqual(startingIn);
      }),
    );
  });
});
