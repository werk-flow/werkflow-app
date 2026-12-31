import { expect, test, type Page } from '@playwright/test';
import { EMPTY_CALENDAR_BOARD } from '@/lib/calendar/board';
import type { OrgRole } from '@/lib/roles';
import { boardCell, loadingRow } from './calendar-views-support';
import { openContractFixture } from './open-fixture';

async function openWeek(page: Page, role: OrgRole) {
  await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
  await page.addInitScript((role) => {
    location.hash = `week::${role}`;
  }, role);
  await openContractFixture(page, 'office-start', { stylesheet: true });
  const calendar = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
  const personal = role === 'employee';
  const days = personal ? 7 : 5;
  await expect(loadingRow(calendar, 1)).toHaveCount(personal ? 0 : 1);
  // The hidden loading header includes the name column.
  await expect(calendar.getByRole('columnheader', { includeHidden: true })).toHaveCount(days + 1);
  // The retry can scroll the page past the fixture's separate route skeleton.
  const top = await loadingRow(calendar, 0).evaluate((row) => row.getBoundingClientRect().top + scrollY);
  await page.evaluate((empty) => {
    window.calendarContract.plan = {
      jobs: [],
      board: {
        ...empty,
        rows: [
          {
            employeeRecordId: 'alex',
            userId: 'contract-caller',
            displayName: 'Alex Test',
            role: 'employee',
            hasLogin: true,
            teamId: null,
            teamName: null,
            entryDate: null,
            exitDate: null,
            accessEndDate: null,
          },
        ],
        days: [
          {
            employeeRecordId: 'alex',
            date: '2026-09-08',
            baseTargetMinutes: 480,
            targetMinutes: 480,
            reason: 'working',
            label: null,
            absence: null,
            pendingVacation: false,
          },
        ],
      },
    };
    window.calendarContract.resolveRead(0, '', false);
  }, EMPTY_CALENDAR_BOARD);
  await calendar.getByRole('button', { name: 'Erneut versuchen', exact: true }).press('Enter');
  const grid = calendar.getByRole('grid', { name: 'Plantafel' });
  const person = grid.getByRole('row', { name: 'Alex Test', exact: true });
  await expect(person).toBeVisible();
  await expect(grid.getByRole('columnheader')).toHaveCount(days + 1);
  return { grid, person, top };
}

test('the compact personal week keeps the only row at its loading position with role, hours and keyboard navigation', async ({
  page,
}) => {
  const { grid, person, top } = await openWeek(page, 'employee');
  const ready = await person.evaluate((row) => row.getBoundingClientRect().top + scrollY);
  expect(Math.abs(ready - top)).toBeLessThanOrEqual(8);
  const header = grid.getByRole('rowheader');
  await expect(header).toHaveCount(1);
  await expect(header.getByText('Alex Test')).toBeVisible();
  await expect(header.getByText('Handwerker/in')).toBeVisible();
  await expect(header.getByText('0/8 Std.')).toBeVisible();
  await expect(grid.getByRole('button')).toHaveCount(0);
  const monday = boardCell(page, 'alex', '2026-09-07');
  await expect(monday).toHaveAttribute('tabindex', '0');
  await monday.press('ArrowRight');
  await expect(boardCell(page, 'alex', '2026-09-08')).toBeFocused();
});

for (const role of ['admin', 'buero'] as const) {
  test(`${role} can still fold and reopen a team of one in the compact week`, async ({ page }) => {
    const { grid, person } = await openWeek(page, role);
    const toggle = grid.getByRole('button', { name: 'Ohne Team 1', exact: true });
    await toggle.press('Enter');
    await expect(person).toHaveCount(0);
    await toggle.press('Space');
    await expect(person.getByRole('button', { name: 'Alex Test', exact: true })).toBeVisible();
    await expect(person.getByText('Handwerker/in')).toHaveCount(0);
  });
}
