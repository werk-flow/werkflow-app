// docs/features/employee-management.md, "Access and employment lifecycle": a return after an exit
// keeps the earlier employment, and the days between belong to neither (werk-flow/werkflow-planning#1249).
import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';

import { addLocalDays } from '@werkflow/domain/berlin';
import {
  employmentDatesBetween,
  employmentOf,
  isEmployedBetween,
  type EmploymentInterval,
} from './employment';

// Left on 31 May, back since 6 July.
const RETURNED: EmploymentInterval = {
  entryDate: '2026-07-06',
  exitDate: null,
  earlier: [{ firstDay: '2020-01-01', lastDay: '2026-05-31' }],
};

describe('a person who came back', () => {
  test.each<[string, string, string, boolean]>([
    ['the day before the first entry', '2019-12-31', '2019-12-31', false],
    ['the first entry day', '2020-01-01', '2020-01-01', true],
    ['the exit day', '2026-05-31', '2026-05-31', true],
    ['the day after the exit', '2026-06-01', '2026-06-01', false],
    ['the month between', '2026-06-01', '2026-06-30', false],
    ['the day before the return', '2026-07-05', '2026-07-05', false],
    ['the day of the return', '2026-07-06', '2026-07-06', true],
    ['the month of the return', '2026-07-01', '2026-07-31', true],
  ])('%s', (_name, from, to, employed) => {
    expect(isEmployedBetween(RETURNED, from, to)).toBe(employed);
  });

  test('shows the current dates, or those of the earlier employment when only it lies in the days asked for', () => {
    const first = { entryDate: '2020-01-01', exitDate: '2026-05-31' };
    const current = { entryDate: '2026-07-06', exitDate: null };
    expect(employmentDatesBetween(RETURNED, '2026-05-25', '2026-05-31')).toEqual(first);
    expect(employmentDatesBetween(RETURNED, '2026-06-08', '2026-06-14')).toEqual(current);
    expect(employmentDatesBetween(RETURNED, '2026-07-06', '2026-07-12')).toEqual(current);
    // Joined, the days between the exit and the return would read as employed.
    expect(employmentDatesBetween(RETURNED, '2026-05-01', '2026-07-31')).toEqual(current);
  });

  test('back on the day after the exit, no day is missing', () => {
    const employment = { ...RETURNED, entryDate: '2026-06-01' };
    expect(isEmployedBetween(employment, '2026-05-31', '2026-05-31')).toBe(true);
    expect(isEmployedBetween(employment, '2026-06-01', '2026-06-01')).toBe(true);
  });
});

test('the latest earlier employment counts, whatever the order of the rows', () => {
  const employment = employmentOf({
    entry_date: '2026-07-06',
    exit_date: '2026-09-30',
    employee_earlier_employments: [
      { first_day: '2024-01-01', last_day: '2026-05-31' },
      { first_day: null, last_day: '2022-12-31' },
    ],
  });
  expect(employmentDatesBetween(employment, '2022-12-01', '2026-06-30')).toEqual({
    entryDate: '2024-01-01',
    exitDate: '2026-05-31',
  });
  expect(employmentDatesBetween(employment, '2022-12-01', '2022-12-31')).toEqual({
    entryDate: null,
    exitDate: '2022-12-31',
  });
});

test('a range is employed exactly when one of its days lies in the record’s dates or an earlier employment', () => {
  const day = fc.integer({ min: 0, max: 40 }).map((offset) => addLocalDays('2026-05-15', offset));
  const optionalDay = fc.option(day, { nil: null });
  const inside = (date: string, first: string | null, last: string | null) =>
    !(first !== null && date < first) && !(last !== null && date > last);
  fc.assert(
    fc.property(
      fc.record({
        entryDate: optionalDay,
        exitDate: optionalDay,
        earlier: fc.array(fc.record({ firstDay: optionalDay, lastDay: day }), { maxLength: 3 }),
      }),
      day,
      fc.integer({ min: 0, max: 10 }),
      (drawn, from, length) => {
        // The database accepts no employment that ends before it begins.
        fc.pre(!(drawn.entryDate && drawn.exitDate && drawn.exitDate < drawn.entryDate));
        fc.pre(drawn.earlier.every(({ firstDay, lastDay }) => !firstDay || firstDay <= lastDay));
        const days = Array.from({ length: length + 1 }, (_, index) => addLocalDays(from, index));
        const expected = days.some(
          (date) =>
            inside(date, drawn.entryDate, drawn.exitDate) ||
            drawn.earlier.some(({ firstDay, lastDay }) => inside(date, firstDay, lastDay)),
        );
        expect(isEmployedBetween(drawn, from, addLocalDays(from, length))).toBe(expected);
      },
    ),
  );
});
