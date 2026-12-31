import { expect, test } from '@playwright/test';
import { REVERSED_HISTORY_RANGE } from '@/components/zeiterfassung/entry-history-range';
import { openContractFixture } from './open-fixture';

test('reversing the dates cancels both office reads and leaves only the editable filters and reset', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-30T10:00:00Z'));
  await openContractFixture(page, 'entry-history-buero', { stylesheet: true });
  const entries = page.getByRole('region', { name: 'Zeiteinträge', exact: true });
  const rows = entries.locator('[data-time-entry]');
  const changes = entries.getByRole('region', { name: 'Direkte Änderungen an erfassten Zeiten' });
  const from = entries.getByRole('group', { name: 'Von', exact: true });
  const to = entries.getByRole('group', { name: 'Bis', exact: true });
  const reset = entries.getByRole('button', { name: 'Standardzeitraum zeigen' });
  await expect(changes).toBeVisible();
  await page.evaluate(() => {
    window.historyWindowReads = [];
    window.holdHistory = true;
  });
  await entries.getByRole('button', { name: 'Einträge aktualisieren' }).click();
  await expect.poll(() => page.evaluate(() => window.historyWindowReads?.length)).toBe(2);
  await from.getByText('2026', { exact: true }).click();
  await page.keyboard.press('ArrowUp');
  await expect(from).toBeFocused();
  await expect(from).toContainText('30.11.2027');
  await expect(to).toContainText('13.01.2027');
  await expect(entries.getByText(REVERSED_HISTORY_RANGE, { exact: true })).toBeVisible();
  await expect(reset).toBeVisible();
  await expect(entries.getByRole('button', { name: 'Einträge aktualisieren' })).toHaveCount(0);
  await expect(rows).toHaveCount(0);
  await expect(changes).toHaveCount(0);
  await expect(entries.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(0);
  expect(
    await page.evaluate(() => window.historyWindowReads?.map(({ kind, signal }) => [kind, signal.aborted])),
  ).toEqual([
    ['time-entries', true],
    ['time-entry-audit-events', true],
  ]);
  await page.evaluate(() => {
    window.holdHistory = false;
    window.releaseHistory();
  });
  await expect(reset).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(changes).toBeVisible();
  await expect(reset).toHaveCount(0);
  await page.keyboard.press('ArrowUp');
  await reset.click();
  await expect(from).toContainText('30.11.2026');
  await expect(changes).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.historyWindowReads?.length)).toBe(6);
});

test('same-day history reads the entire Berlin date and retries a real read failure', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-07T10:00:00Z'));
  await openContractFixture(page, 'entry-history-employee', { stylesheet: true });
  const entries = page.getByRole('region', { name: 'Zeiteinträge', exact: true });
  const rows = entries.locator('[data-time-entry]:visible');
  await expect(rows).not.toHaveCount(0);
  await page.evaluate(() => {
    window.historyWindowReads = [];
    window.failHistory = true;
  });
  const to = entries.getByRole('group', { name: 'Bis', exact: true });
  await to.getByRole('button', { name: 'Kalender öffnen' }).click();
  await page.getByRole('button', { name: 'Zum vorherigen Monat' }).click();
  await page
    .getByRole('grid')
    .getByRole('button', { name: /Montag, 7\. September 2026/ })
    .click();
  const retry = entries.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeVisible();
  await expect(rows).toHaveCount(0);
  await page.evaluate(() => {
    window.failHistory = false;
  });
  await retry.click();
  await expect(rows).not.toHaveCount(0);
  const day = { from: '2026-09-06T22:00:00.000Z', to: '2026-09-07T21:59:59.999Z' };
  expect(await page.evaluate(() => window.historyWindowReads?.map(({ from, to }) => ({ from, to })))).toEqual(
    [day, day],
  );
});
