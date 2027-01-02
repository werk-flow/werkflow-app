import { expect, test, type Page } from '@playwright/test';
import { billingQuerySchema, type MaintenanceBillingRow } from '@/lib/maintenance/billing-types';
import { switchScheme } from '@/lib/testing/scheme';
import { appFonts } from './app-fonts';
import { typeIntoDatePickerById, visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// A visit renders as a stacked row and as a table row; the stylesheet shows the one its width fits.
const shownRow = (page: Page) =>
  page.getByRole('main', { includeHidden: true }).locator('[data-row-id]').filter({ visible: true });

async function openBillingFixture(
  page: Page,
  fixture: Window['uiContractFixture'],
  answered: Promise<void> | ((settled: boolean) => Promise<void>) = Promise.resolve(),
  changed: Partial<MaintenanceBillingRow> = {},
) {
  await page.route('http://localhost/api/background-read?**', async (route) => {
    const encoded = new URL(route.request().url()).searchParams.get('input');
    const input: unknown = JSON.parse(encoded ?? 'null');
    const query = billingQuerySchema.parse(input);
    await (typeof answered === 'function' ? answered(query.settled) : answered);
    const result = await page.evaluate((asked) => window.maintenanceBillingAccess.read(asked), {
      includeRows: query.includeRows,
      settled: query.settled,
    });
    if (result.success) result.page.rows = result.page.rows.map((row) => ({ ...row, ...changed }));
    await route.fulfill({
      status: result.success ? 200 : result.error === 'load_failed' ? 500 : 403,
      json: result,
    });
  });
  await openContractFixture(page, fixture, { stylesheet: true });
}

test('a billing decision removes the visit in its first frame and a refusal restores it with its values', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing');
  await expect(page.getByRole('button', { name: 'Offen 1', exact: true })).toBeVisible();
  const row = shownRow(page);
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
  const row = shownRow(page);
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

/** The keys of the decisions sent so far, by which the database knows a repeated one. */
const decisionKeys = (page: Page) =>
  page.evaluate(() =>
    window.uiContractWrites.calls.map(({ input }) =>
      input && typeof input === 'object' && 'idempotencyKey' in input ? input.idempotencyKey : null,
    ),
  );

test('a billing decision runs once at a time, keeps the focus in its form and repeats a lost answer under its key', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing');
  await shownRow(page).getByRole('button', { name: 'In Sykasoft abgerechnet', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const number = dialog.getByLabel('Rechnungsnummer in Sykasoft (optional)');
  const save = dialog.getByRole('button', { name: 'In Sykasoft abgerechnet', exact: true });
  await number.fill('SR-2037-7');
  await save.click();
  await expectHeldWrite(page, 'billing-decision');
  await expect(number, 'the pressed button took the focus with it').toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('9');
  await expect(number, 'the form changed while its save was pending').toHaveValue('SR-2037-7');
  await expectHeldWrite(page, 'billing-decision');

  await answerHeldWrite(page, 'untyped_refusal');
  const lost = dialog.getByText('Die Antwort ist ausgeblieben. Versuche es erneut.', { exact: true });
  await expect(lost).toBeVisible();
  await expect(number).toHaveValue('SR-2037-7');
  await expect(number).toBeFocused();
  await page.keyboard.press('Enter');
  await expectHeldWrite(page, 'billing-decision', 'billing-decision');
  await expect(lost, 'the failed save still shows while the next one runs').toBeHidden();
  const [first, repeated] = await decisionKeys(page);
  expect(first).toEqual(expect.any(String));
  expect(repeated, 'the same decision was sent as a new one').toBe(first);

  await answerHeldWrite(page, 'maintenance_billing_stale');
  await number.fill('SR-2037-8');
  await save.click();
  await expectHeldWrite(page, 'billing-decision', 'billing-decision', 'billing-decision');
  expect((await decisionKeys(page))[2], 'a changed decision repeated the earlier one').not.toBe(first);
});

test('a decision that was saved without its answer keeps its key when the refreshed list no longer has the visit', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing');
  await shownRow(page).getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const reason = dialog.getByLabel('Begründung');
  await reason.fill('Im Vertrag enthalten');
  await dialog.getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  await expectHeldWrite(page, 'billing-decision');
  await answerHeldWrite(page, 'lost_answer');
  await expect(dialog.getByText('Die Antwort ist ausgeblieben. Versuche es erneut.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Offen 0', exact: true, includeHidden: true })).toBeVisible();
  await expect(shownRow(page)).toHaveCount(0);
  await expect(reason).toHaveValue('Im Vertrag enthalten');

  await dialog.getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  await expectHeldWrite(page, 'billing-decision', 'billing-decision');
  const [first, repeated] = await decisionKeys(page);
  expect(first).toEqual(expect.any(String));
  expect(repeated, 'the saved decision was sent as a new one').toBe(first);
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
});

test('a refresh that fails while the office types leaves the decision as it is typed', async ({ page }) => {
  await openBillingFixture(page, 'maintenance-billing');
  await shownRow(page).getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  const reason = page.getByRole('dialog').getByLabel('Begründung');
  await reason.pressSequentially('Im Vertrag');
  await page.evaluate(() => window.maintenanceBillingAccess.failRead('load_failed'));
  await page
    .getByRole('button', { name: 'Abrechnung aktualisieren', includeHidden: true })
    .dispatchEvent('click');
  await expect(visibleText(page, 'Diese Angaben konnten nicht aktualisiert werden')).toBeVisible();
  await expect(reason).toBeFocused();
  await page.keyboard.type(' enthalten');
  await expect(reason).toHaveValue('Im Vertrag enthalten');
});

test('a decision without its reason saves nothing and leads to the field until it is filled', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing');
  await shownRow(page).getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const reason = dialog.getByLabel('Begründung');
  const missing = dialog.getByText('Gib eine Begründung mit mindestens 3 Zeichen ein.', { exact: true });
  await dialog.getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
  await expect(missing).toBeVisible();
  await expect(reason).toBeFocused();
  await page.keyboard.type('Im Vertrag enthalten');
  await expect(missing).toBeHidden();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});

test('the billing table keeps its headers where they are when the rows arrive, and a row starts on one line', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const rows = Promise.withResolvers<void>();
  await openBillingFixture(page, 'maintenance-billing', rows.promise);
  const headers = page.getByRole('columnheader');
  const starts = () => headers.evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().left));
  await expect(headers).toHaveCount(4);
  const loading = await starts();
  rows.resolve();
  const row = shownRow(page);
  await expect(row).toBeVisible();
  expect(await starts()).toEqual(loading);

  const middle = async (text: string) => {
    const box = await row.getByText(text, { exact: true }).boundingBox();
    if (!box) throw new Error(`„${text}“ is not on screen`);
    return box.y + box.height / 2;
  };
  const number = await middle('AUF-2037-42');
  for (const text of ['ANL-2037-1', 'Erledigt', 'In Sykasoft abgerechnet', 'Nicht abrechnen'])
    expect(Math.abs((await middle(text)) - number), `„${text}“ left the row's first line`).toBeLessThan(2);
});

test('open visits whose first read answers after the switch to „Erledigt“ never appear there', async ({
  page,
}) => {
  const open = Promise.withResolvers<void>();
  const settled = Promise.withResolvers<void>();
  const asked: boolean[] = [];
  await openBillingFixture(page, 'maintenance-billing', (wantsSettled) => {
    asked.push(wantsSettled);
    return (wantsSettled ? settled : open).promise;
  });
  await expect.poll(() => asked).toEqual([false]);
  // An open visit offers its decision. The observer also sees one that shows for a single frame.
  await page.evaluate(() => {
    const seen = () => {
      const under = document.querySelector('[aria-label="Abrechnungsstand"] [aria-pressed="true"]');
      const visit = document.querySelector('[data-focus-key*=":nicht_abzurechnen:"]');
      if (under?.textContent === 'Erledigt' && visit) document.body.dataset.openUnderSettled = 'true';
    };
    new MutationObserver(seen).observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ['aria-pressed'],
    });
  });
  // The switch aborts the first read; without that, its late answer arrives.
  const ended = Promise.race([page.waitForEvent('requestfailed'), page.waitForEvent('requestfinished')]);
  await page.getByRole('button', { name: 'Erledigt', exact: true }).click();
  await expect.poll(() => asked).toEqual([false, true]);
  open.resolve();
  await ended;
  settled.resolve();
  await expect(shownRow(page).getByRole('button', { name: 'Zurücknehmen', exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => document.body.dataset.openUnderSettled),
    'an open visit stood under „Erledigt“',
  ).toBeUndefined();
});

for (const [screen, width] of [
  ['phone', 375],
  ['desktop', 1280],
] as const)
  test(`on the ${screen} a visit without customer and number names what it has, and a long number stays in its row`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const changed: Partial<MaintenanceBillingRow> = { client_name: null, job_number: null, plans: null };
    await openBillingFixture(page, 'maintenance-billing', undefined, changed);
    const row = shownRow(page);
    await expect(row.getByText('12.11.2037', { exact: true })).toBeVisible();
    await expect(row.getByText('Heizzentrale', { exact: true })).toBeVisible();
    await expect(row).not.toContainText('null');
    await row.getByRole('button', { name: 'Nicht abrechnen', exact: true }).click();
    await expect(
      page.getByRole('dialog').getByText('Wartungsbesuch. Die Entscheidung bleibt im Verlauf erhalten.'),
    ).toBeVisible();

    // A job number is typed by hand and up to 100 characters long.
    changed.job_number = `AUF-${'2037'.repeat(24)}`;
    changed.equipment = `ANL-${'2037'.repeat(24)}`;
    await openBillingFixture(page, 'maintenance-billing', undefined, changed);
    await expect(row).toContainText(changed.job_number);
    const overflow = await row.evaluate(
      (element) =>
        [element, ...element.querySelectorAll('td, p, span')].filter((part) => {
          const cell = part.closest('td') ?? element;
          return part.getBoundingClientRect().right > cell.getBoundingClientRect().right + 1;
        }).length,
    );
    expect(overflow, 'a long number left its row or cell').toBe(0);
  });

test('a route 403 for an organization change discards billing details while a transient read failure retains the stale page', async ({
  page,
}) => {
  await openBillingFixture(page, 'maintenance-billing-access');
  const main = page.getByRole('main', { includeHidden: true });
  const invoice = main.getByText('Rechnung RE-2037-42', { exact: true });
  await expect(invoice.filter({ visible: true })).toBeVisible();
  await page.evaluate(() => window.maintenanceBillingAccess.failRead('load_failed'));
  await page.getByRole('button', { name: 'Abrechnung aktualisieren', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'eventuell nicht mehr aktuell' })).toBeVisible();
  await expect(invoice.filter({ visible: true })).toBeVisible();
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
  await expect(visibleText(main, 'Rechnung RE-2037-42', true)).toBeVisible();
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

test('@ACCEPT a changed retry keeps the reason and the original key after a lost answer', async ({
  page,
}, info) => {
  const dialog = await openDueAction(page, 'none');
  await page.addStyleTag({ content: appFonts() });
  await dialog.getByRole('combobox', { name: 'Aktion' }).click();
  await page.getByRole('option', { name: 'Fälligkeit überspringen' }).click();
  const reason = dialog.getByLabel('Begründung');
  const save = dialog.getByRole('button', { name: 'Aktion ausführen' });
  await reason.fill('Ersatzteil fehlt');
  await save.click();
  await expectHeldWrite(page, 'due-exception');
  await answerHeldWrite(page, 'lost_answer');
  await expect(dialog.getByRole('alert')).toBeVisible();

  const changed = 'Lieferung verschoben';
  await reason.fill(changed);
  await save.click();
  await expectHeldWrite(page, 'due-exception', 'due-exception');
  const [first, second] = await sentWrites(page);
  const original = first?.input;
  if (!original || typeof original !== 'object' || !('idempotencyKey' in original))
    throw new Error('Missing retry key');
  expect(original).toMatchObject({ reason: 'Ersatzteil fehlt', idempotencyKey: expect.any(String) });
  expect(second?.input).toEqual({ ...original, reason: changed });
  await answerHeldWrite(page, 'attempt_changed');
  await expect(dialog.getByRole('alert')).toHaveText(
    'Ein früherer Versuch hat andere Werte gespeichert. Lade die Seite neu und prüfe, was gespeichert ist.',
  );
  await expect(reason).toHaveValue(changed);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
    for (const scheme of ['light', 'dark'] as const) {
      await switchScheme(page, scheme);
      await page.screenshot({
        path: info.outputPath(`refused-${width}-${scheme}.png`),
        animations: 'disabled',
      });
    }
  }

  await save.click();
  await expectHeldWrite(page, 'due-exception', 'due-exception', 'due-exception');
  expect((await sentWrites(page))[2]?.input).toEqual(second?.input);
  await answerHeldWrite(page, 'attempt_changed');
  await expect(reason).toHaveValue(changed);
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
  await answerHeldWrite(page, 'create_failed');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByLabel('Titel')).toHaveValue('Wartungsvertrag WV-2037-9 prüfen');
  await save.click();
  await expectHeldWrite(page, 'create-follow-up', 'create-follow-up');
  const [first, retryInput] = await page.evaluate(() =>
    window.uiContractWrites.calls.map(({ input }) => input),
  );
  if (!first || typeof first !== 'object' || !('attemptKey' in first)) throw new Error('Missing attempt key');
  const lostKey = first.attemptKey;
  expect(lostKey).toEqual(expect.any(String));
  expect(retryInput).toEqual(first);
  await expect(owner).toBeFocused();

  // Closing the dialog after a lost answer keeps the attempt for the same values,
  // also when another follow-up is saved in between.
  await answerHeldWrite(page, 'lost_answer');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const reopen = page.getByRole('button', { name: 'Dialog öffnen', exact: true });
  const sent: [string, ...string[]] = ['create-follow-up', 'create-follow-up', 'create-follow-up'];
  await reopen.click();
  await dialog.getByLabel('Titel').fill('Anlage vor Ort ansehen');
  await save.click();
  await expectHeldWrite(page, ...sent);
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  for (const keepsKey of [true, false]) {
    await reopen.click();
    await save.click();
    sent.push('create-follow-up');
    await expectHeldWrite(page, ...sent);
    const repeated = (await sentWrites(page)).at(-1)?.input;
    if (!repeated || typeof repeated !== 'object' || !('attemptKey' in repeated))
      throw new Error('Missing attempt key');
    expect({ ...repeated, attemptKey: lostKey }, 'the repeat changed its values').toEqual(first);
    if (keepsKey) expect(repeated.attemptKey).toBe(lostKey);
    else expect(repeated.attemptKey, 'an answered attempt was sent again').not.toBe(lostKey);
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);
  }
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
  await expect(invoice.filter({ visible: true })).toBeVisible();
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
  await expect(visibleText(main, 'Rechnung RE-2037-42', true)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zurücknehmen', exact: true })).toBeVisible();
});
