import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

async function openPhoneDay(page: Page, width: number, role: 'admin' | 'buero') {
  await page.setViewportSize({ width, height: 812 });
  await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
  await page.addInitScript((role) => {
    location.hash = `day::${role}`;
  }, role);
  await openContractFixture(page, 'office-start', { stylesheet: true });
  await expect.poll(() => page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
}

test('a timed visit hidden on the next day never makes its assignee look free', async ({ page }) => {
  await openPhoneDay(page, 375, 'admin');
  await page.evaluate(() => {
    window.calendarContract.resolveRead(0, 'Rohrprüfung');
    window.calendarContract.plan = {
      board: { rows: [], days: [], dispatch: [], materialDemandJobIds: [], rowlessAssignees: [] },
      jobs: [
        {
          id: 'visit',
          title: 'Wartung',
          status: 'nicht_bearbeitet',
          priority: 'mittel',
          plannedDate: '2026-09-09',
          plannedTime: '10:00',
          estimatedDurationMinutes: 45,
          assignedUserIds: ['contract-caller'],
          jobNumber: null,
          executionState: null,
          plannedWorkingMinutes: null,
          location: null,
          clientName: null,
          clientAddress: null,
          projectName: null,
          projectNumber: null,
        },
      ],
    };
  });

  const person = page.getByRole('region', { name: 'Alex Test' });
  await expect(person).toContainText('Der Tag ist frei.');
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Termine', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Nächster Tag' }).click();
  await expect(person).toContainText('Termine ausgeblendet');
  await expect(person).not.toContainText('Der Tag ist frei.');
  await expect(person).not.toContainText('Wartung');
  await person.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(person.getByText('Wartung')).toBeVisible();
  expect(await page.evaluate(() => window.calendarContract.reads.length)).toBe(2);
});
