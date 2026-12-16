import { expect, test, type Page } from '@playwright/test';
import { billingQuerySchema } from '@/lib/maintenance/billing-types';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

async function openBillingFixture(page: Page, fixture: Window['uiContractFixture']) {
  await page.route('http://localhost/api/background-read?**', async (route) => {
    const encoded = new URL(route.request().url()).searchParams.get('input');
    const input: unknown = JSON.parse(encoded ?? 'null');
    const query = billingQuerySchema.parse(input);
    const result = await page.evaluate(
      (includeRows) => window.maintenanceBillingAccess.read(includeRows),
      query.includeRows,
    );
    await route.fulfill({
      status: result.success ? 200 : result.error === 'load_failed' ? 500 : 403,
      json: result,
    });
  });
  await openContractFixture(page, fixture);
}

test('a billing decision removes the visit in its first frame and a refusal restores it with its values', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing');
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
  await openBillingFixture(page, 'maintenance-billing-invoiced');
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

test('a route 403 for an organization change discards billing details while a transient read failure retains the stale page', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing-access');
  const main = page.getByRole('main', { includeHidden: true });
  const invoice = main.getByText('Rechnung RE-2037-42', { exact: true });
  await expect(invoice).toBeVisible();
  await page.evaluate(() => window.maintenanceBillingAccess.failRead('load_failed'));
  await page.getByRole('button', { name: 'Abrechnung aktualisieren', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'eventuell nicht mehr aktuell' })).toBeVisible();
  await expect(invoice).toBeVisible();
  await page.evaluate(() => window.maintenanceBillingAccess.failRead('organization_changed'));
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(invoice).toHaveCount(0);
  await expect(main.getByText('Du hast keinen Zugriff auf die Abrechnung.', { exact: true })).toBeVisible();
});

test('losing the office role unmounts the billing reader and its open decision dialog', async ({ page }) => {
  await openBillingFixture(page, 'maintenance-billing-access');
  const main = page.getByRole('main', { includeHidden: true });
  await page.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.evaluate(() => window.maintenanceBillingAccess.setRole('employee'));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(main.getByText('Rechnung RE-2037-42', { exact: true })).toHaveCount(0);
  await expect(main.getByText('Im Vertrag enthalten', { exact: false })).toHaveCount(0);
  await expect(main.getByText('Du hast keinen Zugriff auf die Wartung.', { exact: true })).toBeVisible();
});

test('a definitive organization_changed write refusal closes the dialog and discards retained rows', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing-access');
  const main = page.getByRole('main', { includeHidden: true });
  await page.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Begründung').fill('Falscher Besuch');
  await dialog.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  await expectHeldWrite(page, 'billing-decision');
  await page.evaluate(() => window.maintenanceBillingAccess.failRead('organization_changed'));
  await answerHeldWrite(page, 'organization_changed');
  await expect(dialog).toHaveCount(0);
  await expect(main.getByText('Rechnung RE-2037-42', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Die Entscheidung wurde abgelehnt.' }),
  ).toBeVisible();
  await page.evaluate(() => window.maintenanceBillingAccess.failRead(null));
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(main.getByText('Rechnung RE-2037-42', { exact: true })).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test('an untyped action rejection keeps the failed save visible until the next denied refresh clears the rows', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing-access');
  const main = page.getByRole('main', { includeHidden: true });
  const invoice = main.getByText('Rechnung RE-2037-42', { exact: true });
  await page.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Begründung').fill('Falscher Besuch');
  await dialog.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  await expectHeldWrite(page, 'billing-decision');
  await answerHeldWrite(page, 'untyped_refusal');
  await expect(
    dialog.getByText('Die Antwort ist ausgeblieben. Versuche es erneut.', { exact: true }),
  ).toBeVisible();
  await expect(invoice).toBeVisible();
  await expect(dialog.getByLabel('Begründung')).toHaveValue('Falscher Besuch');
  await page.evaluate(() => window.maintenanceBillingAccess.failRead('organization_changed'));
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await page.getByRole('button', { name: 'Abrechnung aktualisieren', exact: true }).click();
  await expect(invoice).toHaveCount(0);
  await expect(main.getByText('Du hast keinen Zugriff auf die Abrechnung.', { exact: true })).toBeVisible();
});

test('a failed initial workspace keeps tab navigation and the healthy billing reader available', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing-workspace-error');
  const main = page.getByRole('main');
  await expect(
    main.getByText('Die Wartungsübersicht konnte nicht geladen werden', { exact: true }),
  ).toBeVisible();
  await main.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);
  await page.getByRole('tab', { name: 'Abrechnung', exact: false }).click();
  await expect(main.getByText('Rechnung RE-2037-42', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zurücknehmen', exact: true })).toBeVisible();
});
