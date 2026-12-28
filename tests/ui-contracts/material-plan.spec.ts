import { expect, test } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// Planning material closes the dialog and shows the planned line in the first
// frame. A refusal removes the line and reopens the dialog with the entered
// row and the reason; nothing claims success before the server answered.
test('a refused material plan removes its line and reopens the dialog with the reason', async ({ page }) => {
  await openContractFixture(page, 'material-plan');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: /Im Shop bestellen oder aus Lager entnehmen/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Im Shop bestellen', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Aus Lager entnehmen', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape');
  await main.getByRole('button', { name: 'Material planen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Material planen', exact: true });
  await dialog.getByRole('button', { name: /^Kupferrohr 15 mm/ }).click();
  await expect(dialog.getByRole('textbox', { name: 'Menge', exact: true })).toHaveValue('1');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();

  const plannedLine = main.getByTestId('job-material-line');
  await expect(dialog).toHaveCount(0);
  await expect(plannedLine).toContainText('Kupferrohr 15 mm');
  await expect(plannedLine.getByRole('status', { name: 'Wird gespeichert', exact: true })).toBeVisible();
  await expectHeldWrite(page, 'create-job-material-line');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await answerHeldWrite(page, 'create_failed');
  await expect(plannedLine).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveText('Die Materialposition konnte nicht gespeichert werden.');
  await expect(dialog.getByRole('textbox', { name: 'Menge', exact: true })).toHaveValue('1');
  expect(await page.evaluate(() => window.uiContractMaterial.lines)).toEqual([]);
});

test('a planned line offers a take, keeps reservation in its menu and has no booked actions yet', async ({
  page,
}) => {
  await openContractFixture(page, 'material-plan', { stylesheet: true });
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Material planen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Material planen', exact: true });
  await dialog.getByRole('button', { name: /^Kupferrohr 15 mm/ }).click();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  const line = main.getByTestId('job-material-line');
  await expectHeldWrite(page, 'create-job-material-line');
  const menu = line.getByRole('button', { name: 'Aktionen für Kupferrohr 15 mm', exact: true });
  await expect(menu).toBeDisabled();
  await answerHeldWrite(page, null);
  await expect(menu).toBeEnabled();
  await expect(line.getByRole('button')).toHaveCount(2);
  await expect(line.getByRole('button', { name: 'Entnahme buchen', exact: true })).toBeEnabled();
  await menu.click();
  await expect(page.getByRole('menuitem', { name: /Verbraucht|Zurücklegen/ })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Reservieren', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Material reservieren', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
});

test('a cancelled project lets the office reduce and release its own hold but never raise it', async ({
  page,
}) => {
  await openContractFixture(page, 'material-cancelled-project');
  const line = page.getByTestId('job-material-line');
  const menu = line.getByRole('button', { name: 'Aktionen für Kupferrohr 15 mm', exact: true });
  const change = page.getByRole('menuitem', { name: 'Reservierung ändern', exact: true });
  await menu.click();
  await change.click();
  const dialog = page.getByRole('dialog', { name: 'Material reservieren', exact: true });
  const quantity = dialog.getByRole('textbox', { name: 'Reservierte Menge' });
  await expect(quantity).toHaveValue('5');
  const save = dialog.getByRole('button', { name: 'Speichern', exact: true });
  await quantity.fill('6');
  await save.click();
  await expect(quantity).toHaveAttribute('aria-invalid', 'true');
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
  await quantity.fill('2');
  await save.click();
  await expectHeldWrite(page, 'reservation');
  await answerHeldWrite(page, null);
  await expect(line).toContainText('Reserviert: 2 Stück in Hauptlager');
  await menu.click();
  await change.click();
  await dialog.getByRole('button', { name: 'Freigeben', exact: true }).click();
  await expectHeldWrite(page, 'reservation', 'reservation');
  const target = { lineId: 'project-line', itemId: 'contract-item', locationId: 'contract-location' };
  expect(await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input))).toEqual([
    { ...target, quantity: 2 },
    { ...target, quantity: 0 },
  ]);
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
  await menu.click();
  await expect(page.getByRole('menuitem', { name: 'Position bearbeiten', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /Reservier/ })).toHaveCount(0);
});
