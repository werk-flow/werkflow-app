import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';
import { switchScheme } from '../../lib/testing/scheme';
import { textInDom } from '../golden/support/steps/shared';

// An article's suppliers and dated prices in the article dialog
// (docs/features/inventory.md, "Suppliers", "Prices", "Article dialog"): the
// pack reads as a sentence before it saves, a new price carries its price
// quantity and first day, an article without terms says so, and a failed read
// offers „Erneut versuchen“ in its tab.

async function openArticle(page: Page, label: string) {
  await openContractFixture(page, 'article-terms');
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  await page.addStyleTag({ path: css });
  await page.getByRole('button', { name: label, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Artikel bearbeiten' });
  await expect(dialog).toBeVisible();
  return dialog;
}

const writes = (page: Page) => page.evaluate(() => window.uiContractArticleTermsWrites);

test('the suppliers tab marks the preferred supplier and reads each pack as a sentence', async ({ page }) => {
  const dialog = await openArticle(page, 'Artikel mit Preisen');
  await dialog.getByRole('tab', { name: 'Lieferanten', exact: true }).click();
  await expect(dialog.getByText('Art.-Nr. NR-1601 · 1 Bund = 25 Meter')).toBeVisible();
  await expect(dialog.getByText('Art.-Nr. SR-77-16 · 1 Rolle = 50 Meter')).toBeVisible();
  await expect(dialog.getByText('Bevorzugt', { exact: true })).toHaveCount(1);
});

test('a pack of 0 is refused at its field, and a valid pack saves as the sentence said', async ({ page }) => {
  const dialog = await openArticle(page, 'Artikel mit Preisen');
  await dialog.getByRole('tab', { name: 'Lieferanten', exact: true }).click();
  await dialog
    .getByRole('listitem')
    .filter({ hasText: 'Großhandel Nordrohr' })
    .getByRole('button', { name: 'Bearbeiten', exact: true })
    .click();
  const supplier = page.getByRole('dialog', { name: 'Lieferant bearbeiten' });
  await expect(supplier.getByText('Umrechnung: 1 Bund = 25 Meter.')).toBeVisible();
  const base = supplier.locator('#article-supplier-base-quantity');
  await base.fill('0');
  await supplier.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(base).toBeFocused();
  await expect(base).toHaveAttribute('aria-invalid', 'true');
  expect(await writes(page)).toEqual([]);

  await base.fill('12,5');
  await expect(supplier.getByText('Umrechnung: 1 Bund = 12,5 Meter.')).toBeVisible();
  await supplier.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(supplier).toHaveCount(0);
  expect(await writes(page)).toEqual([
    {
      write: 'saveSupplier',
      input: {
        itemId: 'filled',
        unit: 'meter',
        referenceId: 'ref-nord',
        shownReferences: [
          {
            id: 'ref-nord',
            supplierId: 'nordrohr',
            supplierArticleNumber: 'NR-1601',
            purchaseUnit: 'bundle',
            packQuantity: 1,
            baseQuantity: 25,
            isPreferred: true,
          },
          expect.objectContaining({ id: 'ref-sued' }),
        ],
        supplierId: 'nordrohr',
        supplierName: null,
        supplierArticleNumber: 'NR-1601',
        purchaseUnit: 'bundle',
        packQuantity: 1,
        baseQuantity: 12.5,
        isPreferred: true,
      },
    },
  ]);
});

for (const width of [375, 1280]) {
  test(`the editor keeps both drafts and pairs fields only on desktop at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    const dialog = await openArticle(page, 'Artikel mit Preisen');
    const name = dialog.getByRole('textbox', { name: 'Name', exact: true });
    await name.fill('Kupferrohr');
    const prices = dialog.getByRole('tab', { name: 'Preise', exact: true });
    await prices.focus();
    await prices.press('Enter');
    const amount = dialog.getByRole('textbox', { name: 'Betrag netto', exact: true });
    await amount.fill('42,00');
    const basis = dialog.getByRole('combobox', { name: 'Je', exact: true });
    const top = async (control: typeof amount) =>
      control.evaluate((el) => {
        const form = el.closest('form');
        if (!form) throw new Error('Both controls must belong to the price form.');
        return el.getBoundingClientRect().top - form.getBoundingClientRect().top;
      });
    if (width === 375) expect(await top(basis)).toBeGreaterThan(await top(amount));
    else expect(await top(basis)).toBe(await top(amount));
    await dialog.getByRole('tab', { name: 'Stammdaten' }).click();
    await expect(name).toHaveValue('Kupferrohr');
    await prices.click();
    await expect(amount).toHaveValue('42,00');
    await dialog
      .getByRole('tabpanel', { name: 'Preise' })
      .getByRole('button', { name: 'Schließen', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(await writes(page)).toEqual([]);
  });
}

test('the prices tab shows today’s prices with day and source, and a new price keeps its price quantity', async ({
  page,
}) => {
  const dialog = await openArticle(page, 'Artikel mit Preisen');
  await dialog.getByRole('tab', { name: 'Preise', exact: true }).click();
  const current = dialog.getByRole('region', { name: 'Aktuelle Preise' });
  await expect(current.getByText('412,00 € je 100 m')).toBeVisible();
  await expect(current.getByText('Gilt seit 01.07.2026 · CSV-Import')).toBeVisible();
  await expect(current.getByText('64,90 € je 10 m')).toBeVisible();

  await dialog.getByRole('button', { name: 'Preis speichern', exact: true }).click();
  await expect(dialog.locator('#article-price-amount')).toBeFocused();
  expect(await writes(page)).toEqual([]);

  await dialog.locator('#article-price-amount').fill('418,50');
  await dialog.locator('#article-price-quantity').click();
  await page.getByRole('option', { name: '100 m', exact: true }).click();
  await dialog.getByRole('button', { name: 'Preis speichern', exact: true }).click();
  await expect(dialog.locator('#article-price-amount')).toHaveValue('');
  expect(await writes(page)).toEqual([
    {
      write: 'addPrice',
      input: {
        itemId: 'filled',
        unit: 'meter',
        kind: 'purchase',
        amountCents: 41850,
        priceQuantity: 100,
        validFrom: '2026-11-13',
      },
    },
  ]);
});

// werk-flow/werkflow-planning#811: the fields stay editable while a price
// saves, and an edit made meanwhile keeps the whole form: the amount still
// belongs to the price quantity it was typed beside.
test('an edit made while a price saves keeps the form as the user sees it', async ({ page }) => {
  const dialog = await openArticle(page, 'Artikel mit Preisen');
  await dialog.getByRole('tab', { name: 'Preise', exact: true }).click();
  await page.evaluate(() => {
    window.uiContractArticleTermsHoldPrice = true;
  });
  await dialog.locator('#article-price-amount').fill('418,50');
  await dialog.locator('#article-price-quantity').click();
  await page.getByRole('option', { name: '100 m', exact: true }).click();
  await dialog.getByRole('button', { name: 'Preis speichern', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractArticleTermsReleasePrice !== null)).toBe(true);
  await expect(dialog.getByRole('tab', { disabled: true })).toHaveCount(3);
  await dialog.locator('#article-price-amount').fill('420,00');
  await page.evaluate(() => window.uiContractArticleTermsReleasePrice?.());
  // The write's success handler has run once the button is no longer busy.
  await expect(dialog.getByRole('button', { name: 'Preis speichern', exact: true })).toBeEnabled();
  await expect(dialog.getByRole('tab', { disabled: false })).toHaveCount(3);
  await expect(dialog.locator('#article-price-amount')).toHaveValue('420,00');
  await expect(dialog.locator('#article-price-quantity')).toHaveText('100 m');
  expect(await writes(page)).toHaveLength(1);
});

test('an article without suppliers or prices says so in each tab', async ({ page }) => {
  const dialog = await openArticle(page, 'Artikel ohne Preise');
  await dialog.getByRole('tab', { name: 'Lieferanten', exact: true }).click();
  await expect(dialog.getByText('Noch kein Lieferant hinterlegt.')).toBeVisible();
  await dialog.getByRole('tab', { name: 'Preise', exact: true }).click();
  await expect(dialog.getByText('Noch kein Preis erfasst.')).toBeVisible();
  await expect(dialog.getByText('Kein Preis für heute.')).toHaveCount(2);
});

test('a failed read of the terms offers „Erneut versuchen“ in each tab, and the master data stay usable', async ({
  page,
}) => {
  const dialog = await openArticle(page, 'Artikel mit Lesefehler');
  await expect(dialog.getByRole('button', { name: 'Speichern', exact: true })).toBeEnabled();
  for (const tab of ['Lieferanten', 'Preise']) {
    await dialog.getByRole('tab', { name: tab, exact: true }).click();
    const retry = dialog.getByRole('button', { name: 'Erneut versuchen', exact: true });
    await expect(retry).toBeVisible();
    await retry.click();
  }
  // The retry re-reads the route, through the shared navigation stand-in (service-boundaries.ts).
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual(['refresh', 'refresh']);
});

// Captures of the tabs: filled, empty and failed, phone and desktop, light and dark.
const SHOTS = [
  [
    'Artikel mit Preisen',
    [
      ['Lieferanten', 'lieferanten'],
      ['Preise', 'preise'],
    ],
  ],
  [
    'Artikel ohne Preise',
    [
      ['Lieferanten', 'lieferanten-leer'],
      ['Preise', 'preise-leer'],
    ],
  ],
  ['Artikel mit Lesefehler', [['Preise', 'preise-fehler']]],
] as const;

// One test an article, screen and theme: each opens the fixture, and with it loads the whole contract bundle.
for (const width of [1280, 375]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const [label, tabs] of SHOTS) {
      test(`captures of the tabs of „${label}“ at ${width} px, ${colorScheme}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await switchScheme(page, colorScheme);
        const dialog = await openArticle(page, label);
        for (const [tab, name] of tabs) {
          const trigger = dialog.getByRole('tab', { name: tab, exact: true });
          await trigger.click();
          await expect(trigger).toHaveAttribute('data-state', 'active');
          await page.screenshot({ path: test.info().outputPath(`${name}-${width}-${colorScheme}.png`) });
        }
      });
    }
  }
}

// A search by supplier number drops the open article from the page once that number changes or goes.
async function openListedSuppliers(page: Page) {
  await openContractFixture(page, 'inventory-refresh', { heading: 'Inventar', stylesheet: true });
  const answer = (read: Parameters<Window['uiContractAnswerInventoryRead']>[0]) =>
    page.evaluate((next) => window.uiContractAnswerInventoryRead(next), read);
  await answer('supplier');
  await page
    .getByRole('row', { name: /Kupferrohr 15 mm/ })
    .getByRole('button', { name: 'Aktionen' })
    .click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  const article = page.getByRole('dialog', { name: 'Artikel bearbeiten' });
  await article.getByRole('tab', { name: 'Lieferanten' }).click();
  const settle = (refusal: string | null) =>
    page.evaluate((code) => window.uiContractWrites.answer?.(code), refusal);
  return { answer, article, settle };
}

test('a refused supplier save keeps the draft and the opening number while the list refreshes', async ({
  page,
}) => {
  const { answer, article, settle } = await openListedSuppliers(page);
  await article.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Lieferant bearbeiten' });
  const number = editor.getByRole('textbox', { name: 'Artikelnummer des Lieferanten' });
  await number.fill('NR-3');
  const save = editor.getByRole('button', { name: 'Speichern' });
  await save.click();
  await expect(save).toBeDisabled();
  await page.evaluate(() => (window.uiContractArticleNumber = 'NR-2'));
  await answer('supplier-dropped');
  await settle('supplier_reference_changed');
  await expect(editor.getByText(/inzwischen geändert/)).toBeVisible();
  await expect(number).toHaveValue('NR-3');
  await save.click();
  const edit = {
    kind: 'save-supplier',
    input: { shownReferences: [{ supplierArticleNumber: 'NR-1' }], supplierArticleNumber: 'NR-3' },
  };
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.calls)).toMatchObject([edit, edit]);
  await settle('supplier_reference_changed');
  await editor.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(article.getByText(/Art\.-Nr\. NR-2/)).toBeVisible();
});

async function confirmRemoval(page: Page) {
  const { answer, article, settle } = await openListedSuppliers(page);
  await article.getByRole('button', { name: 'Entfernen' }).click();
  const confirmation = page.getByRole('alertdialog');
  await confirmation.getByRole('button', { name: 'Entfernen' }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.calls.length)).toBe(1);
  return { answer, article, confirmation, settle };
}

test('a refused removal keeps its message and shows the current number after the article left the page', async ({
  page,
}) => {
  const { answer, article, confirmation, settle } = await confirmRemoval(page);
  await page.evaluate(() => (window.uiContractArticleNumber = 'NR-2'));
  await answer('supplier-dropped');
  await settle('supplier_reference_changed');
  await expect(confirmation.getByText(/inzwischen geändert/)).toBeVisible();
  await confirmation.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(article.getByText(/Art\.-Nr\. NR-2/)).toBeVisible();
  // Another refresh reads the article again; the page's own values win as soon as it lists the article.
  await page.evaluate(() => (window.uiContractArticleNumber = 'NR-3'));
  await answer('supplier-dropped');
  await expect(article.getByText(/Art\.-Nr\. NR-3/)).toBeVisible();
  await answer('supplier');
  await expect(article.getByText(/Art\.-Nr\. NR-1/)).toBeVisible();
});

test('an own removal that drops the article from the page leaves no removed supplier behind', async ({
  page,
}) => {
  const { answer, article, confirmation, settle } = await confirmRemoval(page);
  await page.evaluate(() => (window.uiContractArticleNumber = null));
  await settle(null);
  await answer('supplier-dropped');
  await expect(confirmation).toHaveCount(0);
  await expect(article.getByText('Noch kein Lieferant hinterlegt.')).toBeVisible();
  await expect(article.getByRole('button', { name: 'Lieferant hinzufügen' })).toBeEnabled();
});

test('a failed read of an article that left the page keeps the refusal, offers a retry and keeps the other tabs usable', async ({
  page,
}) => {
  const { answer, article, confirmation, settle } = await confirmRemoval(page);
  await page.evaluate(() => (window.uiContractArticleNumber = 'failed'));
  await answer('supplier-dropped');
  await settle('supplier_reference_changed');
  await expect(textInDom(page, 'Die Lieferanten des Artikels konnten nicht geladen werden')).toBeAttached();
  await expect(confirmation.getByText(/inzwischen geändert/)).toBeVisible();
  await confirmation.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(article.getByText('Die Lieferanten des Artikels konnten nicht geladen werden')).toBeVisible();
  await article.getByRole('tab', { name: 'Stammdaten' }).click();
  await expect(article.getByRole('textbox', { name: /^Name/ })).toBeEditable();
  await article.getByRole('tab', { name: 'Lieferanten' }).click();
  await page.evaluate(() => (window.uiContractArticleNumber = 'NR-2'));
  await article.getByRole('button', { name: /Erneut versuchen/ }).click();
  await answer('supplier-dropped');
  await expect(article.getByText(/Art\.-Nr\. NR-2/)).toBeVisible();
});

test('the supplier from before a failed read stays hidden while the next read runs', async ({ page }) => {
  const { answer, article, confirmation, settle } = await confirmRemoval(page);
  await page.evaluate(() => (window.uiContractArticleNumber = 'failed'));
  await settle(null);
  await answer('supplier-dropped');
  await expect(confirmation).toHaveCount(0);
  const failure = article.getByText('Die Lieferanten des Artikels konnten nicht geladen werden');
  await expect(failure).toBeVisible();
  await page.evaluate(() => (window.uiContractArticleNumber = 'held'));
  await answer('supplier-dropped');
  await expect.poll(() => page.evaluate(() => window.uiContractHeldArticleReads)).toBe(1);
  await expect(failure).toBeVisible();
  await expect(article.getByRole('button', { name: 'Entfernen' })).toHaveCount(0);
});

test('an open form for the first supplier keeps it preferred while the list refreshes', async ({ page }) => {
  const { answer, article, settle } = await confirmRemoval(page);
  await page.evaluate(() => (window.uiContractArticleNumber = null));
  await settle(null);
  await answer('supplier-dropped');
  await article.getByRole('button', { name: 'Lieferant hinzufügen' }).click();
  const preferred = page.getByRole('checkbox', { name: 'Bevorzugter Lieferant' });
  await expect(preferred).toBeDisabled();
  // Another person adds the first supplier, then a refresh fails: the save would be refused, so nothing opens.
  await page.evaluate(() => (window.uiContractArticleNumber = 'NR-2'));
  await answer('supplier-dropped');
  await expect(preferred).toBeDisabled();
  await page.evaluate(() => (window.uiContractArticleNumber = 'failed'));
  await answer('supplier-dropped');
  await expect(textInDom(page, 'Die Lieferanten des Artikels konnten nicht geladen werden')).toBeAttached();
  await expect(preferred).toBeDisabled();
});
