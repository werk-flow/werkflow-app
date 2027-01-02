import { expect, test } from '@playwright/test';
import { interactionTargets } from '../../lib/testing/interaction-audit/browser';
import { interactionRoot } from '../../lib/testing/interaction-audit/measure';
import { openContractFixture } from './open-fixture';

const title = 'Ungespeicherte Änderungen verwerfen?';

test('one Escape closes a saved result even if the question started loading before success', async ({
  page,
}) => {
  await openContractFixture(page, 'dialog-dismiss', { stylesheet: true });
  const edit = page.getByRole('button', { name: 'Bearbeiten' });
  await edit.click();
  await page.getByLabel('Notiz').fill('Später');
  // Finish the save in the same turn, before the lazy import can resolve.
  await page.getByRole('button', { name: 'Speichern' }).evaluate((button: HTMLButtonElement) => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    button.click();
  });
  await expect(
    page.getByRole('dialog', { includeHidden: true }).getByText('Gespeichert', { exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();
});

test.describe('phone sheet', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 812 } });

  test('the interaction audit presses the controls inside the sheet and leaves the sheet itself alone', async ({
    page,
  }) => {
    await openContractFixture(page, 'dialog-dismiss', { stylesheet: true });
    await page.getByRole('button', { name: 'Bearbeiten' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Filter')).toBeFocused();
    const root = interactionRoot(page);
    const targets = await interactionTargets(root);
    expect(targets.some(({ name }) => name === 'Speichern')).toBe(true);
    for (const { path } of targets) await expect(root.locator(path).and(dialog)).toHaveCount(0);
  });

  test('a tap above the edited phone sheet asks, returns focus and discards only on request', async ({
    page,
  }) => {
    await openContractFixture(page, 'textbausteine', { stylesheet: true, heading: 'Textbausteine' });
    const create = page.getByRole('button', { name: 'Textbaustein anlegen', exact: true });
    await create.click();
    const field = page.getByRole('textbox', { name: 'Text' });
    await field.fill('Bitte bestätige den Termin.');
    await page.touchscreen.tap(12, 12);
    const question = page.getByRole('alertdialog', { name: title });
    const back = question.getByRole('button', { name: 'Zurück' });
    await expect(back).toBeFocused();
    await back.click();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Bitte bestätige den Termin.');
    await page.keyboard.press('Escape');
    await question.getByRole('button', { name: 'Verwerfen', exact: true }).click();
    await expect(create).toBeFocused();
  });
});

test('Escape and a press outside the question both keep the edit, and a fresh opening starts clean', async ({
  page,
}) => {
  await openContractFixture(page, 'dialog-dismiss', { stylesheet: true });
  const edit = page.getByRole('button', { name: 'Bearbeiten' });
  await edit.click();
  const field = page.getByLabel('Notiz');
  await field.fill('Vorher anrufen');
  const back = page.getByRole('button', { name: 'Zurück' });
  await page.keyboard.press('Escape');
  await expect(back).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(back).toBeFocused();
  await page.mouse.click(12, 12);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Vorher anrufen');
  await page.getByRole('button', { name: 'Schließen' }).click();
  await expect(edit).toBeFocused();
  await edit.click();
  await expect(field).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();
});

test('searching the dialog and its picker leaves it clean, but choosing an option counts', async ({
  page,
}) => {
  await openContractFixture(page, 'dialog-dismiss', { stylesheet: true });
  const edit = page.getByRole('button', { name: 'Bearbeiten' });
  const customer = page.getByRole('combobox', { name: 'Kunde' });
  await edit.click();
  await page.getByLabel('Filter').fill('Heute');
  await customer.click();
  await page.getByLabel('Suchen…').fill('Bei');
  await page.keyboard.press('Escape');
  await expect(customer).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();
  await edit.click();
  await customer.click();
  await page.getByRole('option', { name: 'Beispiel' }).click();
  await expect(customer).toBeFocused();
  await customer.click();
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(customer).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog', { name: title })).toBeVisible();
});

test('changing the hour with ArrowUp protects the time on Escape', async ({ page }) => {
  await openContractFixture(page, 'dialog-dismiss', { stylesheet: true });
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  const hours = page.getByRole('dialog').locator('[data-segment="hours"]');
  // The keyboard target can cover the visible digits. Click the hours through the frame.
  await hours.locator('..').click({ position: { x: 24, y: 18 } });
  await page.keyboard.press('ArrowUp');
  await expect(hours).toHaveText('09');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog', { name: title })).toBeVisible();
});

test('a date picker gets the first Escape after typing in the form', async ({ page }) => {
  await openContractFixture(page, 'dialog-dismiss', { stylesheet: true });
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  await page.getByLabel('Notiz').fill('Später');
  const calendar = page.getByRole('button', { name: 'Kalender öffnen' });
  await calendar.click();
  await expect(page.getByRole('grid')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('grid')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog', { name: title })).toBeVisible();
});

test('prefills, a later default and picking the current customer all leave the form clean', async ({
  page,
}) => {
  await openContractFixture(page, 'dialog-dismiss', { stylesheet: true });
  const edit = page.getByRole('button', { name: 'Bearbeiten' });
  await edit.click();
  const kind = page.getByRole('combobox', { name: 'Art' });
  await expect(kind).toHaveText('Montage');
  await page.getByRole('button', { name: 'Vorgabe laden' }).click();
  await expect(kind).toHaveText('Wartung');
  const customer = page.getByRole('combobox', { name: 'Kunde' });
  await customer.click();
  await page.getByRole('option', { name: 'Muster' }).click();
  await expect(customer).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();
});

test('typeahead on a closed select edits the form', async ({ page }) => {
  await openContractFixture(page, 'dialog-dismiss', { stylesheet: true });
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  const kind = page.getByRole('combobox', { name: 'Art' });
  await kind.press('w');
  await expect(kind).toHaveText('Wartung');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog', { name: title })).toBeVisible();
});

test('a multi-select choice survives Escape on the list and asks on the form', async ({ page }) => {
  await openContractFixture(page, 'dialog-dismiss', { stylesheet: true });
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  const team = page.getByRole('combobox', { name: 'Team' });
  await team.click();
  await page.getByRole('option', { name: 'Erika' }).click();
  await expect(page.getByRole('option', { name: 'Erika', selected: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(team).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog', { name: title })).toBeVisible();
});

test('a checkbox toggle and a new attachment each protect a fresh dialog', async ({ page }) => {
  await openContractFixture(page, 'dialog-dismiss', { stylesheet: true });
  const edit = page.getByRole('button', { name: 'Bearbeiten' });
  await edit.click();
  await page.getByRole('checkbox', { name: 'Erinnerung' }).check();
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog', { name: title }).getByRole('button', { name: 'Verwerfen' }).click();
  await edit.click();
  const dialog = page.getByRole('dialog');
  await dialog
    .locator('input[type="file"]')
    .setInputFiles({ name: 'Anhang.txt', mimeType: 'text/plain', buffer: Buffer.from('Anhang') });
  await expect(dialog.getByText('Anhang.txt')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog', { name: title })).toBeVisible();
});
