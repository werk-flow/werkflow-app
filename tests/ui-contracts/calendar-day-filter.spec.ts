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

test('hiding the only phone visit offers a reset and leaves an empty colleague free', async ({ page }) => {
  await openPhoneDay(page, 320, 'buero');
  await page.evaluate(() => window.calendarContract.resolveRead(0, 'Rohrprüfung'));

  const day = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
  const unassigned = day.getByRole('region', { name: 'Ohne Zuweisung' });
  const colleague = day.getByRole('region', { name: 'Alex Test' });
  const visit = unassigned.getByText('Rohrprüfung');
  const reset = day.getByRole('button', { name: 'Filter zurücksetzen', exact: true });
  await expect(visit).toBeVisible();
  await expect(reset).toHaveCount(0);
  const filter = page.getByRole('button', { name: /^Filter(,|$)/ });
  await filter.press('Enter');
  await page.getByRole('checkbox', { name: 'Termine', exact: true }).press('Space');
  await page.keyboard.press('Escape');
  await expect(filter).toHaveAccessibleName('Filter, 1 aktiv');
  await expect(visit).toHaveCount(0);
  await expect(colleague).toContainText('Der Tag ist frei.');
  await expect(unassigned).toContainText('Termine ausgeblendet');
  await expect(unassigned).not.toContainText('Der Tag ist frei.');
  await expect(reset).toBeVisible();
  expect((await reset.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await reset.press('Enter');
  await expect(visit).toBeVisible();
  await expect(reset).toHaveCount(0);
  await expect(filter).toHaveAccessibleName('Filter');
  expect(await page.evaluate(() => window.calendarContract.reads.length)).toBe(1);
});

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
