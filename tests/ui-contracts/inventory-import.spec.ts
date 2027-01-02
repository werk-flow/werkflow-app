import { expect, test, type Locator, type Page } from '@playwright/test';
import type { ImportRowOutcome } from '../../lib/inventory/csv-import';
import { expectDockedActions } from './dialog-actions';
import { openContractFixture } from './open-fixture';
import { switchScheme } from '../../lib/testing/scheme';

// werk-flow/werkflow-planning#371: the CSV import previews before it books.
// The preview and the result show the file and the mode the preview was made
// from, the result lists every row with a note, and going back to the mapping
// checks the file for a repeat again. werk-flow/werkflow-planning#477: a
// matched row names each price it changes.
test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'inventory-import');
  // The captures show the dialog as the app styles it.
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  await page.addStyleTag({ path: css });
});

function booked(index: number): ImportRowOutcome {
  return {
    index,
    outcome: 'booked',
    matchedBy: null,
    itemName: `Pressfitting ${index}`,
    unit: 'piece',
    locationName: 'Hauptlager',
    locationCreated: false,
    quantity: 1,
    quantityAfter: 1,
    reason: null,
    itemUnit: null,
    priceChanges: [],
  };
}

function rejectedUnit(index: number): ImportRowOutcome {
  return {
    ...booked(index),
    outcome: 'rejected',
    reason: 'unknown_unit',
    itemName: null,
    quantityAfter: null,
  };
}

async function setContract(page: Page, values: Partial<Window['uiContractImport']>): Promise<void> {
  await page.evaluate((next) => Object.assign(window.uiContractImport, next), values);
}

/** Opens the dialog and chooses a synthetic file of `rows` rows; the last one carries an unknown unit. */
async function chooseFile(page: Page, rows: number, locations?: string[]): Promise<Locator> {
  await page.getByRole('button', { name: 'CSV importieren', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'CSV importieren', exact: true });
  const lines = Array.from({ length: rows }, (_, index) =>
    index === rows - 1
      ? `Pressfitting ${index};Fass;1;Hauptlager`
      : `Pressfitting ${index};Stück;1;${locations?.[index] ?? 'Hauptlager'}`,
  );
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'nordrohr.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(['Artikelname;Einheit;Bestand;Lager', ...lines].join('\n')),
  });
  await expect(dialog.locator('[data-import-repeat-check="clear"]')).toBeVisible();
  return dialog;
}

test('the result lists the rejected row even after more than a hundred accepted rows', async ({ page }) => {
  const outcomes = [...Array.from({ length: 101 }, (_, index) => booked(index)), rejectedUnit(101)];
  await setContract(page, { previewRows: outcomes });
  const dialog = await chooseFile(page, 102);
  await dialog.getByRole('button', { name: 'Vorschau anzeigen', exact: true }).click();
  await dialog.getByRole('button', { name: 'Jetzt buchen', exact: true }).click();
  await expect(dialog.getByText('Unbekannte Einheit: „Fass“.', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Pressfitting 0', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('a second Enter neither books an unread preview nor closes an unread result', async ({ page }) => {
  await setContract(page, { previewRows: [booked(0), rejectedUnit(1)], holdPreview: true });
  const dialog = await chooseFile(page, 2);
  await dialog.getByRole('button', { name: 'Vorschau anzeigen', exact: true }).press('Enter');
  await expect.poll(() => page.evaluate(() => window.uiContractImport.releasePreview !== null)).toBe(true);
  await page.evaluate(() => window.uiContractImport.releasePreview?.());
  const book = dialog.getByRole('button', { name: 'Jetzt buchen', exact: true });
  await expect(book).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeFocused();
  expect(await page.evaluate(() => window.uiContractImport.bookedBatches)).toEqual([]);
  await book.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Fertig', exact: true })).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeFocused();
  expect(await page.evaluate(() => window.uiContractImport.bookedBatches)).toEqual(['batch-1']);
});

test('a mode changed while the preview loads leaves the preview and its mode together', async ({ page }) => {
  await setContract(page, { previewRows: [booked(0), rejectedUnit(1)], holdPreview: true });
  const dialog = await chooseFile(page, 2);
  await dialog.getByRole('button', { name: 'Vorschau anzeigen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractImport.releasePreview !== null)).toBe(true);
  await dialog.getByRole('checkbox', { name: /Nur Stammdaten und Preise/ }).click();
  await page.evaluate(() => window.uiContractImport.releasePreview?.());
  await expect(dialog.getByText('+1 Stück in Hauptlager, danach 1 Stück', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Nur Stammdaten und Preise: Es wird kein Bestand gebucht.')).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractImport.previewModes)).toEqual(['stock']);
});

test('a preview taller than the phone starts at its counts after mapping the last column', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 700 });
  const locations = Array.from({ length: 80 }, (_, index) => `Lager ${index}`);
  const rows = locations.map((locationName, index) => ({ ...booked(index), locationName }));
  await setContract(page, { previewRows: [...rows, rejectedUnit(rows.length)] });
  const dialog = await chooseFile(page, rows.length + 1, locations);
  await dialog.getByRole('combobox', { name: /Notizen/ }).scrollIntoViewIfNeeded();
  await dialog.getByRole('button', { name: 'Vorschau anzeigen' }).click();
  const totals = dialog.getByRole('region', { name: 'Summen' });
  await expect(totals.locator('dl')).toBeInViewport({ ratio: 1 });
});

for (const width of [375, 1280]) {
  test(`CSV keeps cancel and the way back in the footer at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await setContract(page, {
      previewRows: [booked(0), booked(1), booked(2), booked(3), rejectedUnit(4)],
      holdPreview: true,
    });
    const dialog = await chooseFile(page, 5);
    const footer = dialog.locator('[data-pattern="form"] [data-pattern-region="actions"]');
    await expectDockedActions(footer);
    const cancel = footer.getByRole('button', { name: 'Abbrechen' });
    const submit = footer.getByRole('button', { name: 'Vorschau anzeigen' });
    await expect(cancel).toBeInViewport({ ratio: 1 });
    await expect(cancel).toHaveCSS('border-top-width', '0px');
    await expect(submit).toBeInViewport({ ratio: 1 });
    if (width === 375) {
      await expect(cancel).toHaveCSS('height', '44px');
      await expect(submit).toHaveCSS(
        'width',
        await footer.evaluate((element) => getComputedStyle(element).width),
      );
    }
    await dialog.getByRole('combobox', { name: /Notizen/ }).scrollIntoViewIfNeeded();
    await submit.click();
    await expect.poll(() => page.evaluate(() => window.uiContractImport.releasePreview !== null)).toBe(true);
    await expect(cancel).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await page.evaluate(() => window.uiContractImport.releasePreview?.());
    const totals = dialog.getByRole('region', { name: 'Summen' });
    await expect(totals).toBeInViewport({ ratio: 1 });
    const edges = await totals.evaluate((element) => {
      const { left, right } = element.getBoundingClientRect();
      return { left, right };
    });
    const row = dialog.getByTestId('inventory-import-row').filter({ hasText: 'Pressfitting 0' });
    const name = row.getByText('Pressfitting 0', { exact: true });
    const badge = row.getByText('Neu', { exact: true });
    expect(await name.evaluate((element) => element.getBoundingClientRect().left)).toBe(edges.left);
    expect(await badge.evaluate((element) => element.getBoundingClientRect().right)).toBe(edges.right);
    const columns = await totals
      .locator('dt')
      .evaluateAll((labels) => new Set(labels.map((label) => label.getBoundingClientRect().left)).size);
    expect(columns).toBe(width === 375 ? 2 : 4);
    const back = footer.getByRole('button', { name: 'Zurück zur Zuordnung' });
    await expect(back).toBeInViewport({ ratio: 1 });
    await expect(cancel).toHaveCount(0);
    await back.click();
    await expect(dialog.getByRole('combobox', { name: /Artikelname/ })).toBeVisible();
    await cancel.click();
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => window.uiContractImport.bookedBatches)).toEqual([]);
  });
}

test('going back to the mapping after a failed booking checks the file for a repeat again', async ({
  page,
}) => {
  await setContract(page, { previewRows: [booked(0), rejectedUnit(1)], bookFails: true });
  const dialog = await chooseFile(page, 2);
  await dialog.getByRole('button', { name: 'Vorschau anzeigen', exact: true }).click();
  await dialog.getByRole('button', { name: 'Jetzt buchen', exact: true }).click();
  await expect(
    dialog.getByText('Der Import konnte nicht gebucht werden. Versuch es noch einmal.'),
  ).toBeVisible();
  // The failed answer may have hidden a booking that went through.
  await setContract(page, {
    repeatAnswer: { bookedAt: '2026-11-12T08:15:00.000Z', bookedBy: 'Bruno Büro' },
  });
  await dialog.getByRole('button', { name: 'Zurück zur Zuordnung', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Trotzdem fortfahren', exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.uiContractImport.repeatChecks)).toBe(2);
});

/** A row that matches „Rohrschelle 15 mm“ by its Artikelnummer and changes both its prices. */
function repriced(index: number): ImportRowOutcome {
  return {
    ...booked(index),
    matchedBy: 'internal_sku',
    itemName: 'Rohrschelle 15 mm',
    quantityAfter: 13,
    priceChanges: [
      {
        kind: 'purchase',
        old: { amountCents: 300, priceQuantity: 1 },
        new: { amountCents: 320, priceQuantity: 1 },
        validFrom: '2037-11-17',
      },
      { kind: 'sale', old: null, new: { amountCents: 450, priceQuantity: 1 }, validFrom: '2037-11-17' },
    ],
  };
}

/** Opens the preview of a file whose second row changes a matched article's prices. */
async function previewPriceChanges(page: Page): Promise<Locator> {
  await setContract(page, { previewRows: [booked(0), repriced(1), rejectedUnit(2)] });
  const dialog = await chooseFile(page, 3);
  await dialog.getByRole('button', { name: 'Vorschau anzeigen', exact: true }).click();
  await expect(dialog.getByText('Rohrschelle 15 mm', { exact: true })).toBeVisible();
  return dialog;
}

test('a matched row names each price it changes with the old and the new price, and the totals count them', async ({
  page,
}) => {
  const dialog = await previewPriceChanges(page);
  await expect(
    dialog.getByText('Einkaufspreis: 3,00 € je Stk → 3,20 € je Stk ab 17.11.2037', { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByText('Verkaufspreis: bisher keiner → 4,50 € je Stk ab 17.11.2037', { exact: true }),
  ).toBeVisible();
  await expect(
    dialog
      .getByRole('region', { name: 'Summen' })
      .getByText('Geänderte Preise', { exact: true })
      .locator('xpath=..'),
  ).toContainText('2');
});

for (const width of [1280, 375]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`capture vorschau-preise at ${width} px, ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await switchScheme(page, colorScheme);
      await previewPriceChanges(page);
      await page.screenshot({
        path: test.info().outputPath(`csv-vorschau-preise-${width}-${colorScheme}.png`),
        fullPage: true,
      });
    });
  }
}
