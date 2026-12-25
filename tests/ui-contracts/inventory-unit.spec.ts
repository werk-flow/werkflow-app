import { expect, test, type Page } from '@playwright/test';
import { filledPrimaryActions } from '../../lib/testing/primary-actions';
import { openContractFixture } from './open-fixture';
import { switchScheme } from '../../lib/testing/scheme';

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
  for (const prefix of ['Karte', 'Zeile']) {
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
  await page.keyboard.press('Escape');

  // Another query's failed read shows no articles of the query before.
  await expect(article).toBeVisible();
  await answer('other-query-failed');
  await expect(page.getByRole('alert')).toContainText('Das Inventar konnte nicht geladen werden');
  await expect(article).toHaveCount(0);
});

test('the retry of a failed refresh stays busy until its read answers', async ({ page }) => {
  await openContractFixture(page, 'inventory-refresh', { heading: 'Inventar', stylesheet: true });
  const answer = (read: Parameters<Window['uiContractAnswerInventoryRead']>[0]) =>
    page.evaluate((next) => window.uiContractAnswerInventoryRead(next), read);
  const stale = page.getByRole('status').filter({ hasText: 'nicht aktualisiert' });
  const retry = stale.getByRole('button', { name: /Erneut versuchen/ });
  await answer('failed');
  for (const next of ['failed', 'loaded'] as const) {
    await retry.click();
    // The click's own frame is busy in any case; the frames after it show whether the read is followed.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
    expect(await retry.isDisabled()).toBe(true);
    await answer(next);
    if (next === 'failed') await expect(retry).toBeEnabled();
    else await expect(stale).toHaveCount(0);
  }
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

test('past the last page the movements and the orders show only their pager, never an empty list', async ({
  page,
}) => {
  await openContractFixture(page, 'inventory-refresh', { heading: 'Inventar', stylesheet: true });
  for (const [answer, pager, empty] of [
    ['past-the-last-movements', 'Bewegungsseiten', 'Filter zurücksetzen'],
    ['past-the-last-orders', 'Bestellseiten', 'Erste Bestellung anlegen'],
  ] as const) {
    await page.evaluate((read) => window.uiContractAnswerInventoryRead(read), answer);
    await expect(page.getByRole('navigation', { name: pager })).toContainText('Seite nicht mehr vorhanden');
    await expect(page.getByRole('button', { name: empty })).toHaveCount(0);
  }
});

test('a narrow table keeps type and reserved amount without their columns', async ({ page }) => {
  await openUnitFixture(page);
  const row = page.getByLabel(`Zeile ${LISTED}`);
  const reserved = row.getByRole('cell', { name: / reserviert$/ });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(row.getByRole('cell')).toHaveCount(7);
  await expect(row.getByRole('cell', { name: `${LISTED} Material` })).toHaveCount(1);
  await expect(reserved).toHaveCount(1);
  await page.setViewportSize({ width: 1536, height: 900 });
  await expect(row.getByRole('cell')).toHaveCount(9);
  await expect(reserved).toHaveCount(0);
});

test('the preview names the article, its amounts and its places, and offers the steps of its row', async ({
  page,
}) => {
  await openUnitFixture(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.getByRole('button', { name: LISTED, exact: true }).click();
  const preview = page.getByRole('complementary', { name: 'Vorschau' });
  await expect(preview.getByRole('heading', { name: LISTED })).toBeVisible();
  await expect(preview.getByRole('definition')).toHaveText(['4 Meter', '0 Meter', '0 Meter', '4 Meter']);
  await expect(preview.getByRole('region', { name: 'Lager' })).toContainText('Hauptlager');
  // The table gives two columns to the preview; their facts stay in the row.
  await expect(page.getByRole('columnheader', { name: 'Reserviert' })).toHaveCount(0);
  await expect(page.getByRole('row', { name: LISTED }).getByText('0 Meter reserviert')).toBeVisible();
  await expect(preview.getByRole('button', { name: 'Bestand ändern' })).toBeVisible();

  await page.getByRole('button', { name: LEGACY, exact: true }).click();
  await expect(preview.getByRole('heading', { name: LEGACY })).toBeVisible();
  await expect(preview.getByText('Einheit prüfen')).toBeVisible();
  await preview.getByRole('button', { name: 'Bearbeiten' }).click();
  await expect(page.getByRole('dialog', { name: 'Artikel bearbeiten' })).toBeVisible();
});

test('a Lager keeps a short amount on one line and offers a count only while it is active', async ({
  page,
}) => {
  await openUnitFixture(page);
  const amount = page.getByRole('region', { name: 'Hauptlager' }).getByText('4 Meter', { exact: true });
  await expect(amount).toBeVisible();
  const lines = await amount.evaluate((element) => {
    const text = document.createRange();
    text.selectNodeContents(element);
    return text.getClientRects().length;
  });
  expect(lines).toBe(1);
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
  const stepper = await dialog.evaluate((element) => {
    const minus = element.querySelector('[aria-label="Menge verringern"]')?.getBoundingClientRect();
    const plus = element.querySelector('[aria-label="Menge erhöhen"]')?.getBoundingClientRect();
    const input = element.querySelector('#inventory-stock-quantity')?.getBoundingClientRect();
    const reason = element.querySelector('#inventory-stock-reason')?.getBoundingClientRect();
    if (!minus || !plus || !input || !reason) throw new Error('Expected the stock stepper and reason');
    return {
      leftInset: minus.left - reason.left,
      rightInset: reason.right - plus.right,
      gaps: [input.left - minus.right, plus.left - input.right],
    };
  });
  expect(stepper).toEqual({ leftInset: 0, rightInset: 0, gaps: [8, 8] });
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

// One test a screen and theme: each opens the fixture, and with it loads the whole contract bundle.
for (const width of [1280, 375]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`captures of the marked catalog row and form at ${width} px, ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await switchScheme(page, colorScheme);
      await openUnitFixture(page);
      await expect(page.getByLabel(`Karte ${LEGACY}`).getByText('Einheit prüfen')).toBeVisible();
      await page.screenshot({
        path: test.info().outputPath(`catalog-${width}-${colorScheme}.png`),
        fullPage: true,
      });
      const dialog = await submitLegacyArticle(page);
      await expect(dialog.getByText(UNIT_ERROR)).toBeVisible();
      await page.screenshot({ path: test.info().outputPath(`form-${width}-${colorScheme}.png`) });
    });
  }
}
