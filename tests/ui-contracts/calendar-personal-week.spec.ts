import { expect, test } from '@playwright/test';
import { EMPTY_CALENDAR_BOARD } from '@/lib/calendar/board';
import { boardCell } from './calendar-views-support';
import { openContractFixture } from './open-fixture';

test('an employee’s empty desktop week has a keyboard entry point and nothing to add', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
  await page.addInitScript(() => {
    location.hash = 'week::employee';
  });
  await openContractFixture(page, 'office-start', { stylesheet: true });
  const calendar = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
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
  await expect(grid.getByRole('row', { name: 'Alex Test', exact: true })).toBeVisible();
  await expect(grid.getByRole('rowheader').getByText('0/8 Std.')).toBeVisible();
  await expect(grid.getByRole('button')).toHaveCount(0);
  const monday = boardCell(page, 'alex', '2026-09-07');
  await expect(monday).toHaveAttribute('tabindex', '0');
  await monday.press('ArrowRight');
  await expect(boardCell(page, 'alex', '2026-09-08')).toBeFocused();
});
