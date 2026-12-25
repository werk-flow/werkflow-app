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
// match nothing and offers to reset them. Its rows keep every fact at each width.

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
  expect(await page.evaluate(() => window.uiContractInventoryHistoryResets)).toBe(1);
});

test('every fact of a movement stays in the table at 1280 px, with its own column from 1536 px', async ({
  page,
}) => {
  await openMovementsFixture(page);
  const history = page.getByRole('region', { name: 'Bewegungen mit Verlauf' });
  const cells = history.getByRole('row').filter({ hasText: 'Kupferrohr' }).getByRole('cell');
  const time = '01.12.2026, 09:00';
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(cells).toHaveText(
    [
      time,
      /^Kupferrohr 15 mm\s+Grund: Bruch beim Abladen$/,
      'Hauptlager',
      'Korrektur/Ausgang',
      'Ausgang',
      /^-2 Meter\s+Vorher 5 · Danach 3$/,
      'Karla Kirsch',
    ],
    { useInnerText: true },
  );
  await page.setViewportSize({ width: 1536, height: 900 });
  await expect(cells).toHaveText(
    [
      time,
      'Kupferrohr 15 mm',
      'Hauptlager',
      'Korrektur/Ausgang',
      'Ausgang',
      '5',
      '-2 Meter',
      '3',
      'Karla Kirsch',
      'Bruch beim Abladen',
    ],
    { useInnerText: true },
  );
  // A use moves no stock: it shows no sign and no quantity before or after.
  const use = history.getByRole('row').filter({ hasText: 'Kugelhahn' });
  await expect(use.getByRole('cell', { name: '1 Stück', exact: true })).toHaveCount(1);
  await expect(use.getByRole('cell', { name: '—', exact: true })).toHaveCount(4);
});

test('a job or project number stays in one piece at each width', async ({ page }) => {
  await openMovementsFixture(page);
  const history = page.getByRole('region', { name: 'Bewegungen mit Verlauf' });
  for (const width of [375, 768, 1280, 1536, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const link = history.getByRole('link', { name: 'Auftrag AUF-2026-125 · Projekt PRJ-2026-0042' });
    await expect(link).toBeVisible();
    for (const number of ['AUF-2026-125', 'PRJ-2026-0042']) {
      const lines = await link.getByText(number, { exact: true }).evaluate((element) => {
        const text = document.createRange();
        text.selectNodeContents(element);
        return new Set([...text.getClientRects()].map((line) => line.top)).size;
      });
      expect(lines, `${number} at ${width} px`).toBe(1);
    }
  }
});

test('the date range clears as one filter, and a failed history does not call its person unknown', async ({
  page,
}) => {
  await openMovementsFixture(page);
  const chips = page.getByRole('region', { name: 'Filter ohne Verlauf' });
  await expect(chips.getByRole('button', { name: 'Person: Ausgewählt entfernen' })).toBeVisible();
  await chips.getByRole('button', { name: 'Zeitraum: 01.12.2026 – 24.12.2026 entfernen' }).click();
  expect(await page.evaluate(() => window.uiContractInventoryDateResets)).toBe(1);
});

test('orders and waiting baskets fail alone, and a filter holds the orders only', async ({ page }) => {
  await openMovementsFixture(page);
  const basket = { name: /^Warenkorb von Großhandel Nordrohr/ };
  const order = { name: /^Großhandel Nordrohr · NR-2026-4711/ };

  const noBaskets = page.getByRole('region', { name: 'Bestellungen ohne Warenkörbe' });
  await expect(noBaskets.getByText('Die empfangenen Warenkörbe konnten nicht geladen werden')).toBeVisible();
  await expect(noBaskets.getByRole('link', order)).toBeVisible();

  const noOrders = page.getByRole('region', { name: 'Warenkörbe ohne Bestellungen' });
  await expect(noOrders.getByText('Die Bestellungen konnten nicht geladen werden')).toBeVisible();
  await expect(noOrders.getByRole('button', { name: 'Erneut versuchen' })).toBeEnabled();
  await expect(noOrders.getByRole('link', basket)).toBeVisible();

  const filtering = page.getByRole('region', { name: 'Bestellungen während des Filterns' });
  await expect(filtering.getByRole('link', basket)).toBeVisible();
  await expect(filtering.locator('[inert]').getByRole('link')).toHaveAccessibleName(order.name);
});

test('an order shows every fact as a phone row and as a table row', async ({ page }) => {
  await openMovementsFixture(page);
  const orders = page
    .getByRole('region', { name: 'Bestellungen ohne Warenkörbe' })
    .getByRole('region', { name: 'Bestellungen', exact: true });
  await page.setViewportSize({ width: 375, height: 900 });
  await expect(orders.getByRole('listitem')).toHaveText(
    /^Großhandel Nordrohr · NR-2026-4711\s+Teilweise geliefert\s+Auftrag AUF-2026-125 · Bad Erdgeschoss\s+Kommission Haus 3\s+1 Position · 01\.12\.2026$/,
    { useInnerText: true },
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(orders.getByRole('cell')).toHaveText(
    [
      'Großhandel Nordrohr · NR-2026-4711',
      'Auftrag AUF-2026-125 · Bad Erdgeschoss',
      'Haus 3',
      '1',
      'Teilweise geliefert',
      '01.12.2026',
    ],
    { useInnerText: true },
  );
});

test('on a wide screen the row shows the order beside the list and the title still leads to it', async ({
  page,
}) => {
  await openMovementsFixture(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const orders = page.getByRole('region', { name: 'Bestellungen ohne Warenkörbe' });
  const row = orders.getByRole('row', { name: /NR-2026-4711/ });
  const opener = row.getByRole('button', { name: /^Vorschau von/ });
  const title = orders.getByRole('heading', { name: 'Bestellung bei Großhandel Nordrohr' });
  await expect(title).toHaveCount(0);
  await expect(row.getByRole('link')).toHaveAttribute('href', /^\/inventar\/bestellungen\//);

  await row.getByText('Haus 3').click();
  await expect(title).toBeVisible();
  await expect(opener).toHaveAttribute('aria-expanded', 'true');
  // The table gives a column to the preview; its fact stays in the row.
  await expect(orders.getByRole('columnheader', { name: 'Positionen' })).toHaveCount(0);
  await expect(row).toContainText(/\d+ Position(en)?/);
  await expect(orders.getByRole('link', { name: 'Öffnen' })).toHaveAttribute(
    'href',
    /^\/inventar\/bestellungen\//,
  );
  await orders.getByRole('button', { name: 'Vorschau schließen' }).click();
  await expect(title).toHaveCount(0);
  await expect(opener).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(title).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(title).toHaveCount(0);
  await expect(opener).toHaveCount(0);
});

test('without the code of the preview a row leads to its order and the button offers the preview again', async ({
  page,
}) => {
  await openMovementsFixture(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const orders = page.getByRole('region', { name: 'Bestellungen ohne Vorschau' });
  const row = orders.getByRole('row', { name: /NR-2026-4711/ });
  await row.getByRole('button', { name: /^Vorschau von/ }).click();
  await orders.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(orders.getByText('Die Vorschau konnte nicht geladen werden (1)')).toBeVisible();
  await orders.getByRole('button', { name: 'Vorschau schließen' }).click();
  await row.getByText('Haus 3').click();
  await expect
    .poll(() => page.evaluate(() => document.body.dataset['pushed']))
    .toMatch(/^\/inventar\/bestellungen\//);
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
  // The open dialog hides the page behind it from assistive technology.
  const stale = page.getByRole('status', { includeHidden: true }).filter({ hasText: 'nicht aktualisiert' });
  const bus = page.getByRole('region', { name: 'Bus 1', exact: true });
  await bus
    .locator('[data-slot=list-row]')
    .filter({ hasText: 'Kupferrohr' })
    .getByRole('button', { name: 'Umlagern', exact: true })
    .click();
  const note = page
    .getByRole('dialog', { name: 'Bestand umlagern' })
    .getByRole('textbox', { name: /^Notiz/ });
  await note.fill('Für den Notdienst');

  await answer('failed');
  await expect(stale).toHaveCount(1);
  await expect(note).toHaveValue('Für den Notdienst');
  await answer('loaded');
  await expect(stale).toHaveCount(0);
  await expect(note).toHaveValue('Für den Notdienst');
  await page.keyboard.press('Escape');

  // Another page's failed read shows no stock of the page before.
  await expect(bus).toBeVisible();
  await answer('other-page-failed');
  await expect(page.getByRole('alert')).toContainText('Die Bestände konnten nicht geladen werden');
  await expect(bus).toHaveCount(0);
});

for (const width of [375, 1280, 1920])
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
