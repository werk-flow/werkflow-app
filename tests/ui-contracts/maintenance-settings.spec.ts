import { expect, test, type Page } from '@playwright/test';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

const openJobPreferences = (page: Page) =>
  openContractFixture(page, 'maintenance-settings', { heading: 'Aufträge & Projekte' });

test('a maintenance window validates on submit, shows pending immediately and keeps input after refusal', async ({
  page,
}) => {
  await openJobPreferences(page);
  const field = page.getByRole('textbox', { name: 'Fällige Wartungen anzeigen', exact: true });
  const save = page.getByRole('button', { name: 'Wartungsvorlauf speichern', exact: true });
  await field.fill('0');
  await save.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(save).toBeEnabled();
  await field.fill('30');
  await save.click();
  await expect(page.getByRole('button', { name: 'Speichert…', exact: true })).toBeDisabled();
  await expectHeldWrite(page, 'maintenance-lookahead');
  await answerHeldWrite(page, 'update_failed');
  await expect(field).toHaveValue('30');
  await expect(save).toBeEnabled();
  await expect(page.getByRole('alert')).toContainText('Der Wartungsvorlauf konnte nicht gespeichert werden.');
});

test('a live setting refresh adopts a clean field and preserves an unsaved draft, including after refusal', async ({
  page,
}) => {
  await openJobPreferences(page);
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
  await openJobPreferences(page);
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
  await openJobPreferences(page);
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

test('an empty column choice is refused at its group, takes the focus and sends nothing', async ({
  page,
}) => {
  await openJobPreferences(page);
  const number = page.getByRole('checkbox', { name: 'Auftragsnummer', exact: true });
  await number.uncheck();
  await page.getByRole('checkbox', { name: 'Titel / Beschreibung', exact: true }).uncheck();
  await page.getByRole('button', { name: 'Ansicht speichern', exact: true }).click();
  const choices = page.getByRole('group', { name: 'Tabellenspalten' });
  await expect(choices).toBeFocused();
  await expect(choices).toHaveAccessibleDescription(/mindestens eine/);
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);
  await number.check();
  await page.getByRole('button', { name: 'Ansicht speichern', exact: true }).click();
  await expectHeldWrite(page, 'column-preferences');
  await answerHeldWrite(page, 'update_failed');
  await expect(page.getByRole('alert')).toContainText(
    'Die Spalteneinstellungen konnten nicht gespeichert werden.',
  );
  await expect(number).toBeChecked();
});

test('a failed read withholds only its own form, and a failed refresh keeps the draft', async ({ page }) => {
  await openJobPreferences(page);
  const days = page.getByRole('textbox', { name: 'Fällige Wartungen anzeigen', exact: true });
  const number = page.getByRole('checkbox', { name: 'Auftragsnummer', exact: true });
  await number.uncheck();
  await page.evaluate(() => window.uiContractColumnsRefresh(null));
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(1);
  await expect(number).not.toBeChecked();
  await days.fill('30');
  await expect(days).toHaveValue('30');
  await page.evaluate(() => window.uiContractColumnsRefresh(['nr', 'bezeichnung']));
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(0);
  await expect(number).not.toBeChecked();
});

test('the retry of a failed refresh runs until the refresh ends, also when it fails again or gets lost', async ({
  page,
}) => {
  await page.clock.install();
  await openJobPreferences(page);
  await page.evaluate(() => window.uiContractColumnsRefresh(null));
  const retry = page.getByRole('button', { name: 'Erneut versuchen' });
  await retry.click();
  await expect(retry).toBeDisabled();
  await page.evaluate(() => window.uiContractAnswerRefresh());
  await expect(retry).toBeEnabled();
  // The second refresh is never answered.
  await retry.click();
  await expect(retry).toBeDisabled();
  await page.clock.runFor(14_000);
  await expect(retry).toBeDisabled();
  await page.clock.runFor(1_000);
  await expect(retry).toBeEnabled();
});

test('a refused save leaves no error behind once the next save starts, whatever that one finds', async ({
  page,
}) => {
  await openJobPreferences(page);
  const customer = page.getByRole('checkbox', { name: 'Kunde', exact: true });
  const saveColumns = page.getByRole('button', { name: 'Ansicht speichern', exact: true });
  await customer.check();
  await saveColumns.click();
  await expectHeldWrite(page, 'column-preferences');
  await answerHeldWrite(page, 'update_failed');
  await expect(visibleText(page, 'Die Spalteneinstellungen konnten nicht gespeichert werden.')).toBeVisible();
  await customer.uncheck();
  await saveColumns.click();
  await expect(visibleText(page, 'Es gibt keine Änderungen zu speichern.')).toBeVisible();
  await expect(textInDom(page, 'Die Spalteneinstellungen konnten nicht gespeichert werden.')).toHaveCount(0);

  const days = page.getByRole('textbox', { name: 'Fällige Wartungen anzeigen', exact: true });
  const saveDays = page.getByRole('button', { name: 'Wartungsvorlauf speichern', exact: true });
  await days.fill('30');
  await saveDays.click();
  await expectHeldWrite(page, 'column-preferences', 'maintenance-lookahead');
  await answerHeldWrite(page, 'update_failed');
  await expect(visibleText(page, 'Der Wartungsvorlauf konnte nicht gespeichert werden.')).toBeVisible();
  await days.fill('0');
  await saveDays.click();
  await expect(days).toHaveAttribute('aria-invalid', 'true');
  await expect(textInDom(page, 'Der Wartungsvorlauf konnte nicht gespeichert werden.')).toHaveCount(0);
});
