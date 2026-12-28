import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';
import { switchScheme } from '../../lib/testing/scheme';
import { frameBreaches } from '../../lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '../../lib/testing/skeleton-geometry/recorder';
import { appFonts } from './app-fonts';

// The empty movement history of /inventar (docs/features/inventory.md,
// "Movement history"): an organization that has booked nothing says so and
// offers nothing to reset; a search without matches says that the filters
// match nothing and offers to reset them.

const NO_HISTORY = 'Noch keine Bewegungen';
const NO_MATCH = 'Keine Bewegungen gefunden';
const RESET = 'Filter zurücksetzen';

async function openMovementsFixture(page: Page): Promise<void> {
  await openContractFixture(page, 'inventory-movements');
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  await page.addStyleTag({ path: css });
}

test('an organization without movements says so and offers no reset; a search without matches offers it', async ({
  page,
}) => {
  await openMovementsFixture(page);
  const empty = page.getByRole('region', { name: 'Bewegungen ohne Verlauf' });
  await expect(empty.getByText(NO_HISTORY)).toBeVisible();
  await expect(empty.getByRole('button', { name: RESET })).toHaveCount(0);
  await expect(empty.getByText(NO_MATCH)).toHaveCount(0);

  const filtered = page.getByRole('region', { name: 'Bewegungen ohne Treffer' });
  await expect(filtered.getByText(NO_MATCH)).toBeVisible();
  await filtered.getByRole('button', { name: RESET }).click();
  expect(await page.evaluate(() => window.uiContractStockPageChanges)).toEqual([
    { search: '', location: 'all', kind: 'all', person: 'all', from: '', to: '', page: 1 },
  ]);
});

test('both movement dates have a full row on a phone and show the whole date', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openMovementsFixture(page);
  await page.addStyleTag({ content: appFonts() });
  const filters = page.getByRole('region', { name: 'Bewegungen ohne Treffer' });
  const opener = filters.getByRole('button', { name: /^Filter 1$/ });
  await opener.click();
  const sheet = page.getByRole('dialog', { name: 'Filter' });
  for (const name of ['Bewegungen ab', 'Bewegungen bis']) {
    const field = sheet.getByRole('group', { name });
    await expect(field).toContainText('2026');
    const size = await field.evaluate(async (element) => {
      await document.fonts.ready;
      return { width: element.clientWidth, content: element.scrollWidth };
    });
    expect(size.width).toBeGreaterThan(375 / 2);
    expect(size.content).toBeLessThanOrEqual(size.width);
  }
  await sheet.getByRole('button', { name: 'Zeitraum zurücksetzen' }).click();
  expect(await page.evaluate(() => window.uiContractStockPageChanges)).toEqual([
    { from: '', to: '', page: 1 },
  ]);
  await sheet.getByRole('button', { name: 'Ergebnisse anzeigen' }).click();
  await expect(filters.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
});

test('past the last page the movements and the orders show only their pager, never an empty list', async ({
  page,
}) => {
  await openMovementsFixture(page);
  const past = page.getByRole('region', { name: 'Hinter der letzten Seite' });
  await expect(past.getByText('Seite nicht mehr vorhanden')).toHaveCount(2);
  for (const claim of [NO_HISTORY, NO_MATCH, 'Noch keine Bestellungen', 'Keine Bestellungen gefunden'])
    await expect(past.getByText(claim)).toHaveCount(0);
});

test('movement history keeps ten ordered cells and distinguishes stock from use on a phone', async ({
  page,
}) => {
  await openMovementsFixture(page);
  const history = page.getByRole('region', { name: 'Bewegungen mit Verlauf' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(history.getByRole('row').filter({ hasText: 'Kupferrohr' }).getByRole('cell')).toHaveText([
    '01.12.2026, 09:00',
    'Kupferrohr 15 mm',
    'Hauptlager',
    'Korrektur/Ausgang',
    'Ausgang',
    '5',
    '−2 Meter',
    '3',
    'Karla Kirsch',
    'Bruch beim Abladen',
  ]);
  const destination = history.getByRole('link', { name: /AUF-2026-125/ });
  expect(await destination.innerText()).toBe('Auftrag AUF-2026-125\nProjekt PRJ-2026-0042');
  const lines = await destination.evaluate((link) =>
    Array.from(link.children)
      .filter((el) => el.tagName !== 'BR')
      .map((el) =>
        Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
      ),
  );
  expect(lines).toEqual([1, 1]);
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(history.getByRole('listitem').filter({ hasText: 'Kupferrohr' })).toContainText('−2 Meter');
  const use = history.getByRole('listitem').filter({ hasText: 'Kugelhahn' });
  await expect(use.getByRole('link')).toHaveText('Auftrag AUF-2026-125 · Projekt PRJ-2026-0042');
  await expect(use).toContainText('Bestand bleibt gleich');
  await expect(use.getByText('1 Stück', { exact: true })).toBeVisible();
  await expect(use).not.toContainText(/Vorher|Danach/);
  await expect(history.getByRole('listitem').filter({ hasText: 'Kupferrohr' })).toContainText(
    'Vorher 5 · Danach 3',
  );
});

test('the phone keeps the basket in reach and shows the order number on one line after reset', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openMovementsFixture(page);
  await page.addStyleTag({ content: appFonts() });
  const orders = page.getByRole('region', { name: 'Bestellungen' });
  await expect(orders.getByRole('link', { name: 'Warenkorb von Großhandel Nordrohr' })).toHaveAttribute(
    'href',
    '/inventar/warenkoerbe/basket',
  );
  await expect(orders.getByText('Lager Nord', { exact: true })).toBeVisible();
  await expect(orders.getByText('Bestellung unklar', { exact: true })).toBeVisible();
  await orders.getByRole('button', { name: 'Filter 1', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Filter' });
  await expect(sheet.getByRole('radio', { name: 'Storniert' })).toBeChecked();
  await sheet.getByRole('radio', { name: 'Bestellt', exact: true }).click();
  await sheet.getByRole('button', { name: 'Ergebnisse anzeigen' }).click();
  await orders.getByRole('button', { name: RESET }).click();
  expect(await page.evaluate(() => window.uiContractStockPageChanges)).toEqual([
    { orderState: 'bestellt', page: 1 },
    { orderState: null, supplier: null, page: 1 },
  ]);
  const link = orders.getByRole('link', { name: 'Großhandel Nordrohr · GM-20413' });
  const lines = await link.evaluate(async (element) => {
    await document.fonts.ready;
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).lastChild();
    if (!text?.textContent) throw new Error('Missing order number');
    const range = document.createRange();
    range.setStart(text, text.textContent.indexOf('GM-20413'));
    range.setEnd(text, text.textContent.length);
    return range.getClientRects().length;
  });
  expect(lines).toBe(1);
});

test('a stock row gives the article its full first line on a phone and one line on the desktop', async ({
  page,
}) => {
  await openContractFixture(page, 'inventory-employee-stock', { stylesheet: true });
  const row = page
    .getByRole('region', { name: 'Bus 1', exact: true })
    .locator('[data-slot=list-row]')
    .filter({ hasText: 'Röhrengeruchsverschluss' });
  const parts = async () => {
    const [frame, name, quantity, transfer] = await Promise.all([
      row.boundingBox(),
      row.getByText('Röhrengeruchsverschluss').boundingBox(),
      row.getByText('14 Stück', { exact: true }).boundingBox(),
      row.getByRole('button', { name: 'Umlagern', exact: true }).boundingBox(),
    ]);
    if (!frame || !name || !quantity || !transfer) throw new Error('The stock row lost a part.');
    return { frame, name, quantity, transfer };
  };

  await page.setViewportSize({ width: 375, height: 812 });
  const phone = await parts();
  expect(phone.name.width).toBe(phone.frame.width);
  expect(phone.quantity.y).toBeGreaterThanOrEqual(phone.name.y + phone.name.height);
  expect(phone.quantity.x).toBe(phone.name.x);
  expect(phone.transfer.x + phone.transfer.width).toBe(phone.frame.x + phone.frame.width);
  expect(phone.transfer.height).toBe(44);

  await page.setViewportSize({ width: 1280, height: 800 });
  const desktop = await parts();
  expect(desktop.quantity.x).toBeGreaterThan(desktop.name.x + desktop.name.width);
  expect(desktop.transfer.x).toBeGreaterThan(desktop.quantity.x + desktop.quantity.width);
  expect(desktop.quantity.y).toBeLessThan(desktop.name.y + desktop.name.height);
  expect(desktop.frame.height).toBe(52);
});

test('only a place with several pages shows its pager, and „Zurück“ leaves a vanished page for the last one', async ({
  page,
}) => {
  await openContractFixture(page, 'inventory-employee-stock', { stylesheet: true });
  // A line under the last place keeps its own pager apart from the pages of places.
  await expect(page.getByRole('region', { name: 'Anhänger', exact: true }).locator('xpath=../..')).toHaveCSS(
    'border-bottom-width',
    '1px',
  );
  const pager = page.getByRole('navigation', { name: 'Artikelseiten' });
  await expect(pager).toHaveCount(1);
  const store = page.getByRole('region', { name: 'Lager Werkstraße', exact: true });
  await expect(store.getByText('Keine Artikel auf dieser Seite.')).toBeVisible();
  await store.getByRole('button', { name: 'Zurück', exact: true }).click();
  expect(await page.evaluate(() => window.uiContractStockPageChanges)).toEqual([
    { 'stock_page_b0000000-0000-4000-8000-000000000002': 3 },
  ]);
  await expect(
    page.getByRole('region', { name: 'Anhänger', exact: true }).getByText('Keine Artikel in diesem Lager.'),
  ).toBeVisible();
});

test('a failed refresh keeps the open transfer with its entries and the last places', async ({ page }) => {
  await openContractFixture(page, 'inventory-employee-stock', { stylesheet: true });
  const answer = (read: Parameters<Window['uiContractAnswerStockRead']>[0]) =>
    page.evaluate((next) => window.uiContractAnswerStockRead(next), read);
  const bus = page.getByRole('region', { name: 'Bus 1', exact: true });
  await bus
    .locator('[data-slot=list-row]')
    .filter({ hasText: 'Kupferrohr' })
    .getByRole('button', { name: 'Umlagern', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Bestand umlagern' });
  const note = dialog.getByRole('textbox', { name: /^Notiz/ });
  const submit = dialog.getByRole('button', { name: 'Umlagern', exact: true });
  const stale = dialog.getByRole('status').filter({ hasText: 'nicht aktualisiert' });
  await dialog.getByText('Ziellager wählen').click();
  await page.getByRole('option', { name: 'Lager Werkstraße' }).click();
  await note.fill('Für den Notdienst');

  await answer('failed');
  await expect(
    page.getByRole('main', { includeHidden: true }).locator('[data-slot=stale-content]'),
  ).toHaveAttribute('inert', '');
  // A submit through the form must also respect the stale read.
  await dialog.locator('form').evaluate((form) => {
    if (!(form instanceof HTMLFormElement)) throw new Error('Missing transfer form');
    form.requestSubmit();
  });
  const writes = () => page.evaluate(() => window.uiContractWrites.calls);
  expect(await writes()).toEqual([]);
  await expect(submit).toHaveCount(0);
  await expect(note).toHaveValue('Für den Notdienst');
  await stale.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect.poll(() => page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
  await answer('loaded');
  await expect(stale).toHaveCount(0);
  await expect(note).toHaveValue('Für den Notdienst');
  await submit.click();
  await expect
    .poll(writes)
    .toMatchObject([{ kind: 'transfer', input: { note: 'Für den Notdienst', quantity: 1 } }]);
  await page.evaluate(() => window.uiContractWrites.answer?.(null));
  await expect(dialog).toHaveCount(0);

  // Another page's failed read shows no stock of the page before.
  await expect(bus).toBeVisible();
  await answer('other-page-failed');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Die Bestände konnten nicht geladen werden',
  );
  await expect(bus).toHaveCount(0);
});

for (const width of [320, 375, 768, 1280, 1920])
  test(`the field worker's „Lager“ keeps its loading geometry at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await openContractFixture(page, 'inventory-employee-loading', {
      stylesheet: true,
      extraCss: appFonts(),
      heading: 'Lager',
    });
    await startSkeletonGeometry(page);
    const loading = await readSkeletonGeometry(page);
    await page.getByRole('button', { name: 'Bestände zeigen' }).click();
    await expect(page.getByRole('region', { name: 'Bus 1', exact: true })).toBeVisible();
    const ready = await readSkeletonGeometry(page);
    await stopSkeletonGeometry(page);
    expect(loading.skeletons['content:1']).toBeDefined();
    expect(frameBreaches(loading, ready)).toEqual([]);
  });

// One test a screen and theme: each opens the fixture, and with it loads the whole contract bundle.
for (const width of [1280, 375]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`captures of the empty history at ${width} px, ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await switchScheme(page, colorScheme);
      await openMovementsFixture(page);
      const empty = page.getByRole('region', { name: 'Bewegungen ohne Verlauf' });
      await expect(empty.getByText(NO_HISTORY)).toBeVisible();
      await empty.screenshot({ path: test.info().outputPath(`empty-history-${width}-${colorScheme}.png`) });
    });
  }
}
