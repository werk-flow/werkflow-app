import { expect, test, type Page } from '@playwright/test';
import { billingQuerySchema } from '@/lib/maintenance/billing-types';
import { typeIntoDatePickerById } from '../golden/support/steps/shared';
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
  await expect(main.getByText('Du hast keinen Zugriff auf die Abrechnung', { exact: true })).toBeVisible();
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
  await expect(main.getByText('Du hast keinen Zugriff auf die Wartung', { exact: true })).toBeVisible();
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

async function openMaintenanceDialog(
  page: Page,
  fixture: 'maintenance-due-action' | 'maintenance-follow-up',
) {
  await openContractFixture(page, fixture, { stylesheet: true });
  await page.getByRole('button', { name: 'Dialog öffnen', exact: true }).click();
}

async function openDueAction(page: Page, evidence: 'options' | 'none' | 'fail') {
  await openMaintenanceDialog(page, 'maintenance-due-action');
  await answerEvidence(page, evidence);
  return page.getByRole('dialog', { name: 'Fälligkeit bearbeiten' });
}

async function answerEvidence(page: Page, answer: 'options' | 'none' | 'fail') {
  await expect.poll(() => page.evaluate(() => window.maintenanceDialogs.answerEvidence !== null)).toBe(true);
  await page.evaluate((next) => window.maintenanceDialogs.answerEvidence?.(next), answer);
}

const sentWrites = (page: Page) => page.evaluate(() => window.uiContractWrites.calls);

test('completing a due item waits for its evidence, for Enter as for a click, and a failed read leads to its retry', async ({
  page,
}) => {
  await openMaintenanceDialog(page, 'maintenance-due-action');
  const dialog = page.getByRole('dialog', { name: 'Fälligkeit bearbeiten' });
  const run = dialog.getByRole('button', { name: 'Aktion ausführen', exact: true });
  await expect(run).toBeDisabled();
  await answerEvidence(page, 'fail');
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await expect(retry).toBeVisible();
  await run.click();
  await expect(retry).toBeFocused();
  // The retry leaves with the failure: the focus goes to the first evidence, not to the dialog's frame.
  await page.keyboard.press('Enter');
  await answerEvidence(page, 'options');
  await expect(dialog.getByRole('checkbox', { name: 'Wartungsprotokoll · Revision 2' })).toBeFocused();
  expect(await sentWrites(page)).toEqual([]);
});

test('a due item without evidence says so once and sends nothing', async ({ page }) => {
  const dialog = await openDueAction(page, 'none');
  const hint = dialog.getByText('Für diesen Auftrag liegt noch kein versionierter Arbeitsnachweis vor.');
  await expect(hint).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Aktion ausführen', exact: true }).click();
  await expect(hint).toHaveCount(1);
  await expect(dialog.locator('#due-evidence')).toBeFocused();
  expect(await sentWrites(page)).toEqual([]);
});

test('an unfinished visit marks what is missing from top to bottom', async ({ page }) => {
  const dialog = await openDueAction(page, 'options');
  const run = dialog.getByRole('button', { name: 'Aktion ausführen', exact: true });
  const proof = dialog.getByRole('checkbox', { name: 'Wartungsprotokoll · Revision 2' });
  await run.click();
  await expect(proof).toBeFocused();
  await proof.press('Space');
  await expect(dialog.getByText('Wähle mindestens einen versionierten Arbeitsnachweis.')).toHaveCount(0);
  await dialog.getByRole('combobox', { name: 'Ergebnis' }).click();
  await page.getByRole('option', { name: 'Nicht erledigt', exact: true }).click();
  await run.click();
  await expect(dialog.getByLabel('Offene Mängel')).toBeFocused();
  await dialog.getByLabel('Offene Mängel').fill('Brenner zündet verzögert');
  await dialog.getByRole('combobox', { name: 'Nächster Schritt' }).click();
  await page.getByRole('option', { name: 'Rückkehr', exact: false }).click();
  await run.click();
  await expect(dialog.locator('#due-next-action-date')).toBeFocused();
  await expect(dialog.getByText('Bitte gib ein Zieldatum an.')).toBeVisible();
  expect(await sentWrites(page)).toEqual([]);
});

test('a refused evidence choice returns the focus to it, and a failure of the item stands above the buttons', async ({
  page,
}) => {
  const dialog = await openDueAction(page, 'options');
  const run = dialog.getByRole('button', { name: 'Aktion ausführen', exact: true });
  const proof = dialog.getByRole('checkbox', { name: 'Wartungsprotokoll · Revision 2' });
  await proof.click();
  await run.click();
  await expectHeldWrite(page, 'complete-due');
  // The pressed button is disabled now; the focus stays in the form instead of on the dialog's frame.
  await expect(proof).toBeFocused();
  await answerHeldWrite(page, 'maintenance_due_evidence_mismatch');
  const refusal = dialog.getByText('Ein gewählter Nachweis gehört nicht zu diesem Auftrag.');
  await expect(refusal).toBeVisible();
  await expect(proof).toHaveAttribute('aria-invalid', 'true');
  // A press that sends nothing keeps the refusal of the unchanged choice.
  const note = dialog.getByLabel('Notiz (optional)');
  await note.fill('ab');
  await run.click();
  await expect(note).toBeFocused();
  await expect(refusal).toBeVisible();
  await note.fill('');
  await dialog.getByRole('checkbox', { name: 'Messprotokoll · Revision 1' }).click();
  await expect(refusal).toHaveCount(0);
  await run.click();
  await expectHeldWrite(page, 'complete-due', 'complete-due');
  await answerHeldWrite(page, 'maintenance_stale_version');
  const stale = dialog.getByText('Die Fälligkeit wurde inzwischen geändert.', { exact: false });
  await expect(stale).toBeVisible();
  await expect(proof).toHaveAttribute('aria-invalid', 'false');
  // Another action starts clean.
  await dialog.getByRole('combobox', { name: 'Aktion' }).click();
  await page.getByRole('option', { name: 'Termin im Kalender planen', exact: true }).click();
  await expect(stale).toHaveCount(0);
});

test('a late refusal says that nothing was saved and leaves the focus where the user is, and the action waits for the answer', async ({
  page,
}) => {
  const dialog = await openDueAction(page, 'options');
  const proof = dialog.getByRole('checkbox', { name: 'Wartungsprotokoll · Revision 2' });
  await proof.click();
  await dialog.getByRole('button', { name: 'Aktion ausführen', exact: true }).click();
  await expectHeldWrite(page, 'complete-due');
  // The answer is about this action, so another one can only be chosen after it.
  const action = dialog.getByRole('combobox', { name: 'Aktion' });
  const schedule = page.getByRole('option', { name: 'Termin im Kalender planen', exact: true });
  await action.click();
  await expect(schedule).toBeDisabled();
  await page.keyboard.press('Escape');
  await proof.click();
  await dialog.getByRole('checkbox', { name: 'Messprotokoll · Revision 1' }).click();
  const note = dialog.getByLabel('Notiz (optional)');
  await note.fill('Brenner gereinigt');
  await answerHeldWrite(page, 'maintenance_due_evidence_mismatch');
  await expect(dialog.getByText('Die Wartungsaktion konnte nicht gespeichert werden.')).toBeVisible();
  await expect(note).toBeFocused();
  await expect(proof).toHaveAttribute('aria-invalid', 'false');
  await action.click();
  await expect(schedule).toBeEnabled();
});

test('a late refusal of a field that has left the form still says that nothing was saved', async ({
  page,
}) => {
  const dialog = await openDueAction(page, 'options');
  await dialog.getByRole('checkbox', { name: 'Wartungsprotokoll · Revision 2' }).click();
  const outcome = dialog.getByRole('combobox', { name: 'Ergebnis' });
  await outcome.click();
  await page.getByRole('option', { name: 'Nicht erledigt', exact: true }).click();
  await dialog.getByLabel('Offene Mängel').fill('Brenner zündet verzögert');
  await dialog.getByRole('combobox', { name: 'Nächster Schritt' }).click();
  await page.getByRole('option', { name: 'Rückkehr', exact: false }).click();
  await typeIntoDatePickerById(dialog, 'due-next-action-date', '2037-11-20');
  await dialog.getByRole('button', { name: 'Aktion ausführen', exact: true }).click();
  await expectHeldWrite(page, 'complete-due');
  await outcome.click();
  await page.getByRole('option', { name: 'Erledigt', exact: true }).click();
  await expect(dialog.locator('#due-next-action-date')).toHaveCount(0);
  await answerHeldWrite(page, 'maintenance_return_date_taken');
  await expect(dialog.getByText('Die Wartungsaktion konnte nicht gespeichert werden.')).toBeVisible();
  await expect(outcome).toBeFocused();
});

test('Enter plans a due item exactly once, and a lost answer keeps the choice for the next try', async ({
  page,
}) => {
  const dialog = await openDueAction(page, 'options');
  await dialog.getByRole('combobox', { name: 'Aktion' }).click();
  await page.getByRole('option', { name: 'Termin im Kalender planen', exact: true }).click();
  const hours = dialog.getByLabel('Dauer (Stunden)');
  await hours.fill('1,5');
  await typeIntoDatePickerById(dialog, 'due-date', '0202-11-20');
  await hours.press('Enter');
  await expect(dialog.getByText('Bitte wähle ein gültiges Datum.')).toBeVisible();
  await typeIntoDatePickerById(dialog, 'due-date', '2037-11-20');
  await hours.press('Enter');
  await hours.press('Enter');
  await expectHeldWrite(page, 'schedule-visit');
  await answerHeldWrite(page, 'lost_answer');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(hours).toHaveValue('1,5');
  await hours.press('Enter');
  await expectHeldWrite(page, 'schedule-visit', 'schedule-visit');
  const [first, second] = await sentWrites(page);
  // The same retry key: a save whose answer was lost is not made twice.
  expect(second?.input).toEqual(first?.input);
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
});

test.describe('on a device ahead of Berlin', () => {
  test.use({ timezoneId: 'Pacific/Kiritimati' });

  test('a new maintenance contract and a new plan keep the day and the year as typed', async ({ page }) => {
    await openContractFixture(page, 'maintenance-create', { stylesheet: true });
    for (const { open, date } of [
      { open: 'Wartungsvertrag erfassen', date: 'coverage-valid-from' },
      { open: 'Wartungsplan anlegen', date: 'maintenance-first-due' },
    ]) {
      await page.getByRole('button', { name: open, exact: true }).click();
      const dialog = page.getByRole('dialog');
      for (const { typed, shown } of [
        { typed: '2037-11-20', shown: '20.11.2037' },
        { typed: '0202-11-20', shown: '20.11.0202' },
      ]) {
        await typeIntoDatePickerById(dialog, date, typed);
        await page.keyboard.press('Tab');
        await expect(dialog.locator(`#${date}`)).toHaveText(shown);
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  });
});

test('a contract follow-up names a failed owner read once, takes its retry and saves with the default owner', async ({
  page,
}) => {
  await openMaintenanceDialog(page, 'maintenance-follow-up');
  await page.evaluate(() => window.maintenanceDialogs.setOwners('failed'));
  const dialog = page.getByRole('dialog', { name: 'Nachfassaktion anlegen' });
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expect(dialog.locator('#coverage-follow-up-owner')).toBeFocused();
  await expect(dialog.getByText('Bitte wähle eine zuständige Person.')).toHaveCount(0);
  const retry = dialog.getByRole('button', { name: 'Erneut versuchen', exact: true });
  await retry.click();
  await expect.poll(() => page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh']);
  await page.evaluate(() => window.maintenanceDialogs.setOwners('loaded'));
  const owner = dialog.getByRole('combobox', { name: 'Zuständig' });
  await expect(owner).toBeFocused();
  await expect(owner).toContainText('Erika Musterfrau');
  await dialog.getByLabel('Titel').press('Enter');
  await expectHeldWrite(page, 'create-follow-up');
  await answerHeldWrite(page, 'unexpected_error');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByLabel('Titel')).toHaveValue('Wartungsvertrag WV-2037-9 prüfen');
  await save.click();
  await expectHeldWrite(page, 'create-follow-up', 'create-follow-up');
  await expect(owner).toBeFocused();
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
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
  await expect(main.getByText('Du hast keinen Zugriff auf die Abrechnung', { exact: true })).toBeVisible();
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
