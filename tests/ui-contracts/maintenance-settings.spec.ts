import { expect, test } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

test('a maintenance window validates on submit, shows pending immediately and keeps input after refusal', async ({
  page,
}) => {
  await openContractFixture(page, 'maintenance-settings');
  const field = page.getByRole('textbox', { name: 'Fällige Wartungen anzeigen', exact: true });
  const save = page.getByRole('button', { name: 'Wartungsvorlauf speichern', exact: true });
  await field.fill('0');
  await save.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(save).toBeEnabled();
  await field.fill('30');
  await save.click();
  await expect(
    page.getByRole('status', { name: 'Wartungsvorlauf wird gespeichert', exact: true }),
  ).toBeVisible();
  await expectHeldWrite(page, 'maintenance-lookahead');
  await expect(page.getByRole('button', { name: 'Speichert…', exact: true })).toBeDisabled();
  await answerHeldWrite(page, 'update_failed');
  await expect(field).toHaveValue('30');
  await expect(save).toBeEnabled();
  await expect(page.getByRole('alert')).toContainText('Der Wartungsvorlauf konnte nicht gespeichert werden.');
});

test('a live setting refresh adopts a clean field and preserves an unsaved draft, including after refusal', async ({
  page,
}) => {
  await openContractFixture(page, 'maintenance-settings');
  const field = page.getByRole('textbox', { name: 'Fällige Wartungen anzeigen', exact: true });
  await page.evaluate(() => window.uiContractMaintenanceRefresh(45));
  await expect(field).toHaveValue('45');
  await field.fill('30');
  await page.evaluate(() => window.uiContractMaintenanceRefresh(60));
  await expect(field).toHaveValue('30');
  await page.getByRole('button', { name: 'Wartungsvorlauf speichern', exact: true }).click();
  await expectHeldWrite(page, 'maintenance-lookahead');
  await answerHeldWrite(page, 'update_failed');
  await expect(page.getByRole('button', { name: 'Wartungsvorlauf speichern', exact: true })).toBeEnabled();
  await page.evaluate(() => window.uiContractMaintenanceRefresh(70));
  await expect(field).toHaveValue('30');
});

test('an unrelated refresh keeps unsaved columns and a changed saved selection resets them', async ({
  page,
}) => {
  await openContractFixture(page, 'maintenance-settings');
  const number = page.getByRole('checkbox', { name: 'Auftragsnummer', exact: true });
  const customer = page.getByRole('checkbox', { name: 'Kunde', exact: true });
  await number.uncheck();
  await customer.check();
  await page.evaluate(() => window.uiContractMaintenanceRefresh(45));
  await expect(number).not.toBeChecked();
  await expect(customer).toBeChecked();
  await page.evaluate(() => window.uiContractColumnsRefresh(['nr', 'status']));
  await expect(number).toBeChecked();
  await expect(customer).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Status', exact: true })).toBeChecked();
});

test('an edit after a successful save survives the delayed refreshed maintenance value', async ({ page }) => {
  await openContractFixture(page, 'maintenance-settings');
  const field = page.getByRole('textbox', { name: 'Fällige Wartungen anzeigen', exact: true });
  const save = page.getByRole('button', { name: 'Wartungsvorlauf speichern', exact: true });
  await field.fill('30');
  await save.click();
  await expectHeldWrite(page, 'maintenance-lookahead');
  await answerHeldWrite(page, null);
  await expect(save).toBeEnabled();
  await expect(field).toHaveValue('30');
  await field.fill('14');
  await page.evaluate(() => window.uiContractMaintenanceRefresh(30));
  await expect(field).toHaveValue('14');
  await page.evaluate(() => window.uiContractMaintenanceRefresh(45));
  await expect(field).toHaveValue('14');
});
