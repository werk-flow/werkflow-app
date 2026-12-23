import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

for (const [role, width] of [
  ['admin', 1280],
  ['buero', 375],
  ['employee', 375],
] as const) {
  test(`${role} splits the drive between breaks without moving either break`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
    await openContractFixture(page, `entry-history-${role}`, { stylesheet: true });
    const drive = page.getByRole('main').locator('[data-time-entry="correction:day:drive"]:visible');
    const kind = page.getByRole('combobox', { name: 'Art der Zeitkorrektur' });
    const reason = page.getByRole('textbox', { name: /Grund/ });
    if (role !== 'employee') {
      await expect(drive.getByText('Pause · Ende', { exact: true })).toBeVisible();
      await drive.getByRole('button', { name: 'Korrigieren', exact: true }).click();
      await expect(reason).toBeVisible();
      await expect(kind).toHaveCount(0);
      await page.getByRole('button', { name: 'Abbrechen' }).click();
      await expect(page.getByRole('button', { name: 'Tätigkeit danach korrigieren' })).toHaveCount(2);
    }
    await drive
      .getByRole('button', {
        name: role === 'employee' ? 'Korrigieren' : 'Tätigkeit danach korrigieren',
        exact: true,
      })
      .click();
    await kind.click();
    for (const name of ['Zeit ändern', 'Tätigkeit ändern', 'Auftrag ändern'])
      await expect(page.getByRole('option', { name })).toBeVisible();
    await page.getByRole('option', { name: 'Zeit aufteilen' }).click();
    await reason.fill('Fahrt aufteilen');
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect
      .poll(() => page.evaluate(() => window.calendarWriteContract.calls[0]?.input))
      .toMatchObject({
        kind: 'split',
        subjectEmployeeRecordId: 'r1',
        source: { kind: 'correction_application', id: 'day', factId: 'drive' },
        proposedFacts: ['07:00', '07:22', '07:22', '07:45'].map((time) => ({
          timestamp: '2026-09-07T' + time + ':00.000Z',
          activityKind: 'travel',
        })),
      });
  });
}

test('the office edits a clock-out at its own time and splits from the preceding activity start', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-09-09T10:00:00Z'));
  await openContractFixture(page, 'entry-history-admin', { stylesheet: true });
  await page
    .getByRole('main')
    .locator('[data-time-entry="correction:day:end"]:visible')
    .getByRole('button', { name: 'Korrigieren' })
    .click();
  const time = (name: string) => page.getByRole('group', { name, exact: true });
  await expect(time('Neue Zeit')).toHaveText('12:00');
  const kind = page.getByRole('combobox', { name: 'Art der Zeitkorrektur' });
  await kind.click();
  await page.getByRole('option', { name: 'Zeit aufteilen' }).click();
  await expect(time('Beginn')).toHaveText('10:00');
  await expect(time('Trennzeit')).toHaveText('11:00');
  await expect(time('Ende')).toHaveText('12:00');
  await kind.click();
  await page.getByRole('option', { name: 'Zeit ändern' }).click();
  await expect(time('Neue Zeit')).toHaveText('12:00');
});
