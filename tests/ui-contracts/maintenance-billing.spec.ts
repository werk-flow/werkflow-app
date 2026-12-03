import { expect, test } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

test('a billing decision removes the visit in its first frame and a refusal restores it with its values', async ({
  page,
}) => {
  await openContractFixture(page, 'maintenance-billing');
  await expect(page.getByRole('button', { name: 'Offen 1', exact: true })).toBeVisible();
  const row = page.getByRole('main', { includeHidden: true }).locator('[data-row-id]');
  await row.getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Begründung').fill('Im Vertrag enthalten');
  await dialog.getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  await expectHeldWrite(page, 'billing-decision');
  await expect(row).toHaveCount(0);
  await answerHeldWrite(page, 'maintenance_billing_stale');
  await expect(row).toHaveCount(1);
  await expect(
    dialog.getByText('Der Besuch wurde inzwischen anders abgerechnet.', { exact: false }),
  ).toBeVisible();
  await expect(dialog.getByLabel('Begründung')).toHaveValue('Im Vertrag enthalten');
  await dialog.getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Offen 0', exact: true })).toBeVisible();
});

test('reversing an office decision keeps an invoice-settled visit in place while pending, after refusal and after confirmation', async ({
  page,
}) => {
  await openContractFixture(page, 'maintenance-billing-invoiced');
  const row = page.getByRole('main', { includeHidden: true }).locator('[data-row-id]');
  await row.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Begründung').fill('Falscher Besuch');
  await dialog.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  await expectHeldWrite(page, 'billing-decision');
  await expect(row).toHaveCount(1);
  await expect(row.getByText('Rechnung RE-2037-42', { exact: true })).toBeVisible();
  await expect(row.getByRole('status', { name: 'Wird gespeichert', includeHidden: true })).toBeVisible();
  await answerHeldWrite(page, 'unexpected_error');
  await expect(row.getByText('Nicht abzurechnen · Im Vertrag enthalten', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.answer !== null)).toBe(true);
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(1);
  await expect(row.getByText('Rechnung RE-2037-42', { exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Zurücknehmen', exact: true })).toHaveCount(0);
});

test('an authorization refusal discards billing details while a transient read failure retains the stale page', async ({
  page,
}) => {
  await openContractFixture(page, 'maintenance-billing-access');
  const main = page.getByRole('main', { includeHidden: true });
  const invoice = main.getByText('Rechnung RE-2037-42', { exact: true });
  await expect(invoice).toBeVisible();
  await page.evaluate(() => window.maintenanceBillingAccess.failRead('load_failed'));
  await page.getByRole('button', { name: 'Abrechnung aktualisieren', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'eventuell nicht mehr aktuell' })).toBeVisible();
  await expect(invoice).toBeVisible();
  await page.evaluate(() => window.maintenanceBillingAccess.failRead('not_authorized'));
  await page.getByRole('button', { name: 'Erneut laden', exact: true }).click();
  await expect(invoice).toHaveCount(0);
  await expect(main.getByText('Du hast keinen Zugriff auf die Abrechnung.', { exact: true })).toBeVisible();
});

test('losing the office role unmounts the billing reader and its open decision dialog', async ({ page }) => {
  await openContractFixture(page, 'maintenance-billing-access');
  const main = page.getByRole('main', { includeHidden: true });
  await page.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.evaluate(() => window.maintenanceBillingAccess.setRole('employee'));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(main.getByText('Rechnung RE-2037-42', { exact: true })).toHaveCount(0);
  await expect(main.getByText('Im Vertrag enthalten', { exact: false })).toHaveCount(0);
  await expect(main.getByText('Du hast keinen Zugriff auf die Wartung.', { exact: true })).toBeVisible();
});
