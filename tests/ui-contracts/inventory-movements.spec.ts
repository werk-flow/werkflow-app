import { expect, test, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';
import { expectReadable } from './readable';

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

test('the phone sheet shows the saved period, resetting it keeps the search, and closing it returns focus to the filter button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openMovementsFixture(page);
  const filters = page.getByRole('region', { name: 'Bewegungen ohne Treffer' });
  await filters.getByRole('button', { name: /^Filter 1$/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Filter' });
  await expect(sheet.getByRole('group', { name: 'Bewegungen ab' })).toContainText('01.01.2026');
  await expect(sheet.getByRole('group', { name: 'Bewegungen bis' })).toContainText('31.12.2026');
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

test('movement history names job and project and distinguishes stock from use on a phone', async ({
  page,
}) => {
  await openMovementsFixture(page);
  const history = page.getByRole('region', { name: 'Bewegungen mit Verlauf' });
  // Tall enough for the histories the fixture stacks above this one.
  await page.setViewportSize({ width: 1280, height: 2000 });
  const booking = history.getByRole('row').filter({ hasText: 'Kupferrohr' });
  await expectReadable(booking.getByRole('cell', { name: '01.12.2026, 09:00', exact: true }));
  const destination = history.getByRole('link', { name: /AUF-2026-125/ });
  expect(await destination.innerText()).toBe('Auftrag AUF-2026-125\nProjekt PRJ-2026-0042');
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

test('the phone keeps the basket, an unclear order and the filters with their reset in reach', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openMovementsFixture(page);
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
});

test('only a place with several pages shows its pager, and „Zurück“ leaves a vanished page for the last one', async ({
  page,
}) => {
  await openContractFixture(page, 'inventory-employee-stock', { stylesheet: true });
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
