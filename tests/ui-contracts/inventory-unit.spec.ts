import { discardDialogEdits } from './dialog-actions';
import { expect, test, type Page } from '@playwright/test';
import { filledPrimaryActions } from '../../lib/testing/primary-actions';
import { openContractFixture } from './open-fixture';

// The unit list in the catalog (docs/features/inventory.md, "Units"): an
// article saved before the list with a unit outside it shows „Einheit
// prüfen“, and its form marks the unit and refuses the save until a unit
// from the list is chosen.

const LEGACY = 'Bogen 90° 15 mm';
const LISTED = 'Kupferrohr 15 mm';
const UNIT_ERROR = '„Bogen“ ist keine Einheit aus der Liste. Bitte wähle eine Einheit aus.';

async function openUnitFixture(page: Page): Promise<void> {
  await openContractFixture(page, 'inventory-unit');
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  await page.addStyleTag({ path: css });
}

async function submitLegacyArticle(page: Page) {
  await page.getByRole('button', { name: 'Artikel bearbeiten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Artikel bearbeiten' });
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  return dialog;
}

const saves = (page: Page) => page.evaluate(() => window.uiContractInventorySaves);

test('only an article with a unit outside the list shows „Einheit prüfen“, on its card and its row', async ({
  page,
}) => {
  await openUnitFixture(page);
  // The phone offers the card and the desktop the row.
  for (const [prefix, width] of [
    ['Karte', 375],
    ['Zeile', 1280],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByLabel(`${prefix} ${LEGACY}`).getByText('Einheit prüfen')).toBeVisible();
    await expect(page.getByLabel(`${prefix} ${LISTED}`).getByText('Einheit prüfen')).toHaveCount(0);
  }
});

test('a failed refresh keeps the open article dialog with its entries and the last list', async ({
  page,
}) => {
  await openContractFixture(page, 'inventory-refresh', { heading: 'Inventar', stylesheet: true });
  const answer = (read: Parameters<Window['uiContractAnswerInventoryRead']>[0]) =>
    page.evaluate((next) => window.uiContractAnswerInventoryRead(next), read);
  // The open dialog hides the page behind it from assistive technology.
  const stale = page.getByRole('status', { includeHidden: true }).filter({ hasText: 'nicht aktualisiert' });
  const article = page.getByRole('row', { name: new RegExp(LISTED) });
  await page.getByRole('button', { name: 'Artikel anlegen', exact: true }).click();
  const name = page.getByRole('dialog', { name: 'Artikel anlegen' }).getByRole('textbox', { name: /^Name/ });
  await name.fill('Edelstahlbogen 22 mm');

  await answer('failed');
  await expect(stale).toHaveCount(1);
  await expect(name).toHaveValue('Edelstahlbogen 22 mm');
  await answer('loaded');
  await expect(stale).toHaveCount(0);
  await expect(name).toHaveValue('Edelstahlbogen 22 mm');
  await discardDialogEdits(page);

  // Another query's failed read shows no articles of the query before.
  await expect(article).toBeVisible();
  await answer('other-query-failed');
  await expect(page.getByRole('alert')).toContainText('Das Inventar konnte nicht geladen werden');
  await expect(article).toHaveCount(0);
});

test('the previous count disappears while switching from Material to Werkzeug', async ({ page }) => {
  await openContractFixture(page, 'inventory-refresh', { heading: 'Inventar', stylesheet: true });
  await page.evaluate(() => window.uiContractAnswerInventoryRead('material'));
  const count = page.getByRole('status', { name: 'Eintragsanzahl' });
  await expect(count).toHaveText('1–1 von 1');
  const type = page.getByRole('button', { name: 'Typ: Material', exact: true });
  await type.click();
  await page.getByRole('radio', { name: 'Werkzeug', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(type).toHaveCount(0);
  await expect(count).toHaveCount(0);
});

test('the header names no filtered count before the filtered read answers', async ({ page }) => {
  await openContractFixture(page, 'inventory-refresh', { heading: 'Inventar', stylesheet: true });
  const count = page.getByRole('status', { name: 'Eintragsanzahl' });
  await expect(count).toHaveCount(0);
  await page.getByRole('button', { name: /^Typ: Alle/ }).click();
  await page.getByRole('radio', { name: 'Werkzeug', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^Typ: Alle/ })).toHaveCount(0);
  await expect(count).toHaveCount(0);
});

test('a Lager offers a count only while it is active', async ({ page }) => {
  await openUnitFixture(page);
  await expect(page.getByRole('button', { name: 'Hauptlager zählen' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Altlager' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Altlager zählen' })).toHaveCount(0);
});

test('the chosen stock direction changes the effect and Enter saves only the corrected quantity', async ({
  page,
}) => {
  await openUnitFixture(page);
  const trigger = page.getByRole('button', { name: 'Bestand ändern', exact: true });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Bestand ändern' });
  const add = dialog.getByRole('button', { name: 'Hinzufügen' });
  const remove = dialog.getByRole('button', { name: 'Entnehmen' });
  await expect(add).toBeFocused();
  await expect(add).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Tab');
  await expect(remove).toBeFocused();
  await page.keyboard.press('Space');
  await expect(remove).toHaveAttribute('aria-pressed', 'true');
  await expect(add).toHaveAttribute('aria-pressed', 'false');
  const actions = await page.evaluate(filledPrimaryActions, '[role="dialog"]');
  expect(actions.map(({ actions }) => actions)).toEqual([['Speichern']]);
  const quantity = dialog.getByRole('textbox', { name: /Menge/ });
  const frame = quantity.locator('..');
  await expect(frame.getByRole('button', { name: 'Menge verringern' })).toBeVisible();
  await expect(frame.getByRole('button', { name: 'Menge erhöhen' })).toBeVisible();
  const sameEdges = await dialog.evaluate((element) => {
    const stepper = element
      .querySelector('#inventory-stock-quantity')
      ?.parentElement?.getBoundingClientRect();
    const reason = element.querySelector('#inventory-stock-reason')?.getBoundingClientRect();
    if (!stepper || !reason) throw new Error('Expected the stock stepper and reason');
    return stepper.left === reason.left && stepper.right === reason.right;
  });
  expect(sameEdges, 'the number is one frame as wide as the field below it').toBe(true);
  await frame.click({ position: { x: (await frame.evaluate((node) => node.clientWidth)) - 8, y: 8 } });
  await expect(quantity, 'the free end of the frame leads into the number').toBeFocused();
  await quantity.fill('0');
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(quantity).toBeFocused();
  await expect(quantity).toHaveAttribute('aria-invalid', 'true');
  expect(await page.evaluate(() => window.uiContractAdjustment)).toBeNull();
  await quantity.fill('2,5');
  await expect(dialog.getByText('Diese Aktion zieht 2,5 Meter aus Hauptlager ab.')).toBeVisible();
  await quantity.press('Enter');
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => window.uiContractAdjustment)).toMatchObject({
    direction: 'remove',
    quantity: '2,5',
    locationId: 'lager',
  });
});

test('the form marks a unit outside the list, focuses it and saves only after a listed unit is chosen', async ({
  page,
}) => {
  await openUnitFixture(page);
  const dialog = await submitLegacyArticle(page);
  const unit = dialog.locator('#inventory-item-unit');
  await expect(dialog.getByText(UNIT_ERROR)).toBeVisible();
  await expect(unit).toBeFocused();
  await expect(unit).toHaveAttribute('aria-invalid', 'true');
  expect(await saves(page)).toEqual([]);

  await unit.click();
  await page.getByRole('option', { name: 'Stück', exact: true }).click();
  await expect(dialog.getByText(UNIT_ERROR)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  expect(await saves(page)).toEqual(['piece']);
});

for (const activation of ['click', 'Enter']) {
  test(`only a changed stock direction or quantity asks to discard with ${activation}`, async ({ page }) => {
    await openUnitFixture(page);
    const open = page.getByRole('button', { name: 'Bestand ändern', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Bestand ändern' });
    const choose = async (name: string) => {
      const button = dialog.getByRole('button', { name });
      if (activation === 'click') await button.click();
      else await button.press(activation);
    };
    await open.click();
    await choose('Hinzufügen');
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
    for (const name of ['Entnehmen', 'Menge erhöhen']) {
      await open.click();
      await choose(name);
      await discardDialogEdits(page);
      await expect(open).toBeFocused();
    }
  });
}

test('a nested Lager draft survives Escape without editing the stock form', async ({ page }) => {
  await openUnitFixture(page);
  const open = page.getByRole('button', { name: 'Bestand ändern', exact: true });
  await open.click();
  const picker = page.getByRole('combobox', { name: 'Lager', exact: true });
  async function create() {
    await picker.click();
    await page.getByRole('button', { name: 'Neues Lager erstellen' }).click();
  }
  await create();
  const field = page.getByRole('textbox', { name: 'Name', exact: true });
  await field.fill('Werkstatt');
  await page.keyboard.press('Escape');
  await expect(field).toBeHidden();
  await create();
  await expect(field).toHaveValue('Werkstatt');
  await page.keyboard.press('Escape');
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
});
