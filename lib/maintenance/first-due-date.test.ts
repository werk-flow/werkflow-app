import { expect, test } from 'bun:test';
import { maintenanceFirstDueDateError } from './first-due-date';

test.each([
  ['2026-12-03', '2021-12-03', false],
  ['2026-12-03', '2021-12-02', true],
  ['2028-02-29', '2023-02-28', false],
  ['2028-02-29', '2023-02-27', true],
  ['2027-01-31', '2022-01-31', false],
  ['2027-01-31', '2022-01-30', true],
  ['2026-12-03', '', false],
])('on %s first due %s needs a newer date: %s', (today, due, invalid) => {
  expect(Boolean(maintenanceFirstDueDateError(due, today))).toBe(invalid);
});
