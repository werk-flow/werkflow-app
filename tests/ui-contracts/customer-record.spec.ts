import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test('a failed customer read keeps the open follow-up and its draft through recovery', async ({ page }) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  await page.getByRole('button', { name: 'Nächsten Schritt bearbeiten' }).click();
  const draft = page.getByRole('dialog').getByLabel('Notiz');
  await draft.fill('Morgen zurückrufen');
  const toggle = page.getByRole('button', { name: 'Kundendaten umschalten', includeHidden: true });
  await toggle.dispatchEvent('click');
  const record = page.getByRole('group', { name: 'Geladene Arbeit', includeHidden: true });
  await expect(record.locator('[data-slot="stale-content"]')).toHaveAttribute('inert', '');
  await expect(draft).toHaveValue('Morgen zurückrufen');
  await toggle.dispatchEvent('click');
  await expect(record.locator('[data-slot="stale-content"]')).toHaveCount(0);
  await expect(draft).toHaveValue('Morgen zurückrufen');
});

test('a failed refresh of an empty request list offers a retry until the next successful read', async ({
  page,
}) => {
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  const toggle = page.getByRole('button', { name: 'Anfragen umschalten' });
  const retry = page.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toHaveCount(0);
  await toggle.click();
  await retry.click();
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
  await toggle.click();
  await expect(retry).toHaveCount(0);
});

test('a visit change still refreshes a job retained after a failed work read', async ({ page }) => {
  await page.clock.install();
  await openContractFixture(page, 'customer-work', { stylesheet: true });
  await page.getByRole('button', { name: 'Arbeitsdaten umschalten' }).click();
  await page.evaluate(() =>
    window.calendarContract.emit('planning_occurrences', { id: 'visit', job_id: '1' }),
  );
  await page.clock.runFor(250);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
});
