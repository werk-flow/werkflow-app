import { expect, test, type Locator, type Page } from '@playwright/test';

import { expectNoAxeViolations } from '../audit/support/axe';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

const main = (page: Page): Locator => page.getByRole('main');
const region = (page: Page, name: string): Locator =>
  main(page).locator(`[data-pattern-region="${name}"]`).filter({ visible: true });
const rowOf = (page: Page, number: string): Locator => page.getByRole('row').filter({ hasText: number });
const figure = (page: Page, name: string): Locator => region(page, 'figures').getByRole('button', { name });
const filter = (page: Page, name: string): Locator =>
  region(page, 'filters').getByRole('button', { name, exact: true });

async function open(page: Page, width = 1280): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'open-items', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Rechnungen',
  });
}

const request = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => window.listNavigationContract.requests.at(-1));

/** Answers the latest choice, as the route does once its read is through. */
async function commit(page: Page, address?: string): Promise<void> {
  await page.evaluate((given) => {
    const href = given ?? window.listNavigationContract.requests.at(-1);
    if (!href) throw new Error('The page asked for no address.');
    window.listNavigationContract.commit(href);
  }, address);
}

async function change(page: Page, world: Partial<Window['uiContractOpenItems']>): Promise<void> {
  await page.evaluate((changes) => {
    Object.assign(window.uiContractOpenItems, changes);
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, world);
}

test('a customer row names who owes what since when, and opens the invoice', async ({ page }) => {
  await open(page);
  await expect(main(page).getByText('7 offene Posten bei Kunden, 3 überfällig')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Rechnungsbereiche' }).getByRole('link')).toHaveText([
    'Ausgang',
    'Eingang',
    'Offene Posten',
  ]);
  await expect(page.getByRole('link', { name: 'Offene Posten', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('columnheader')).toHaveText(['Kunde', 'Rechnungsnummer', 'Frist', 'Offen']);

  const partPaid = rowOf(page, 'RE-2026-0131').getByRole('cell');
  await expect(partPaid).toHaveText([
    'Gaststätte Alter Hafen0555 01 20 31',
    'RE-2026-0131',
    '04.12.202624 Tage überfällig',
    '2.380,00 €von 4.760,00 €',
  ]);
  await expect(partPaid.getByRole('link', { name: '0555 01 20 31' })).toHaveAttribute(
    'href',
    'tel:0555012031',
  );
  await expect(rowOf(page, 'RE-2026-0138')).toContainText('1 Tag überfällig');
  // Nobody has to be called about an invoice that is not overdue.
  await expect(rowOf(page, 'RE-2026-0147').getByRole('cell')).toHaveText([
    'Hausverwaltung LindenhofRechnung an WEG Lindenhof 4 bis 12',
    'RE-2026-0147Abschlagsrechnung',
    '01.01.2027fällig',
    '5.950,00 €',
  ]);
  await expect(rowOf(page, 'RE-2026-0139').getByRole('cell')).toHaveText([
    'Familie Öztürk',
    'RE-2026-0139Storniert',
    'Guthaben',
    '-321,30 €',
  ]);

  const invoice = await page.evaluate(() => window.uiContractOpenItems.customers[0]?.id);
  await expect(rowOf(page, 'RE-2026-0131').getByRole('link', { name: /^Rechnung öffnen/ })).toHaveAttribute(
    'href',
    `/rechnungen/${invoice}`,
  );
  await rowOf(page, 'RE-2026-0131').getByText('04.12.2026').click();
  expect(await request(page)).toBe(`/rechnungen/${invoice}`);
  await expectNoAxeViolations(page, 'open items of customers', { include: 'main' });
});

test('a supplier row names the next deadline and the expected credit, and opens its invoice', async ({
  page,
}) => {
  await open(page);
  await commit(page, '/ui-contracts?bei=lieferanten');
  await expect(page.getByRole('columnheader')).toHaveText(['Lieferant', 'Rechnungsnummer', 'Frist', 'Offen']);
  await expect(rowOf(page, 'NL-204518').getByRole('cell')).toHaveText([
    'Nordlicht Haustechnik-Großhandel GmbHGutschrift über 146,37 € erwartet',
    'NL-204518',
    '01.01.2027Skontofrist, fällig 17.01.2027',
    '1.487,50 €',
  ]);
  await expect(rowOf(page, '2026-4410').getByRole('cell')).toHaveText([
    'Kältebedarf Sonnwald GmbH',
    '2026-4410',
    '23.12.20265 Tage überfällig',
    '412,93 €',
  ]);
  await expect(rowOf(page, 'GS-30098').getByRole('cell')).toHaveText([
    'Nordlicht Haustechnik-Großhandel GmbH',
    'GS-30098Gutschrift',
    'Guthaben',
    '-214,20 €',
  ]);

  const rows = page.getByRole('row');
  const id = await page.evaluate(
    () => window.uiContractOpenItems.suppliers.find((item) => item.number === 'NL-204377')?.id,
  );
  await expect(rowOf(page, 'NL-204377').getByRole('link')).toHaveAttribute(
    'href',
    `/rechnungen/eingang/${id}`,
  );
  await expect(rows.getByRole('button')).toHaveCount(0);
  await rowOf(page, 'NL-204377').click();
  expect(await request(page)).toBe(`/rechnungen/eingang/${id}`);

  // A payment on a rejected invoice is due back, with no deadline.
  await change(page, {
    suppliers: await page.evaluate(() =>
      window.uiContractOpenItems.suppliers.slice(0, 1).map((item) => ({
        ...item,
        supplierName: null,
        number: null,
        status: 'rejected',
        deadline: null,
        daysOverdue: 0,
        owedCents: 0,
        openCents: 0,
        creditCents: item.openCents,
      })),
    ),
  });
  await expect(rowOf(page, 'Ohne Nummer').getByRole('cell')).toHaveText([
    'Unbekannter Lieferant',
    'Ohne NummerAbgelehnt',
    'Guthaben',
    '-412,93 €',
  ]);
  await expectNoAxeViolations(page, 'open items of suppliers', { include: 'main' });
});

test('a Skonto day is never called the due day, also where the invoice states no due day', async ({
  page,
}) => {
  await open(page);
  await change(page, {
    suppliers: await page.evaluate(() =>
      window.uiContractOpenItems.suppliers
        .slice(1, 3)
        .map((item, index) => (index === 1 ? { ...item, dueDate: null } : item)),
    ),
  });
  await commit(page, '/ui-contracts?bei=lieferanten');
  const deadlineOf = (number: string) => rowOf(page, number).getByRole('cell').filter({ hasText: '12.2026' });
  await expect(deadlineOf('2026/11702')).toHaveText('30.12.2026Skontofrist, fällig 15.01.2027');
  await expect(deadlineOf('NL-204377')).toHaveText('31.12.2026Skontofrist');

  await page.setViewportSize({ width: 375, height: 812 });
  const cards = region(page, 'results').locator('[data-slot="list-row"]').filter({ visible: true });
  const withDueDate = cards.filter({ hasText: '2026/11702' });
  await expect(withDueDate.getByText('Skonto bis 30.12.2026', { exact: true })).toBeVisible();
  await expect(withDueDate.getByText('fällig 15.01.2027', { exact: true })).toBeVisible();
  const withoutDueDate = cards.filter({ hasText: 'NL-204377' });
  await expect(withoutDueDate).toContainText('Skonto bis 31.12.2026');
  await expect(withoutDueDate).not.toContainText('fällig');
});

test('a figure, a filter and the search show at once, combine in the address and come back with the history', async ({
  page,
}) => {
  await open(page);
  await expect(region(page, 'figures').getByRole('button')).toHaveText([
    '12.865 €Offen bei KundenAnzeigen',
    '4.837 €Kunden, überfälligAnzeigen',
    '5.920 €Offen bei LieferantenAnzeigen',
    '413 €Lieferanten, überfälligAnzeigen',
  ]);
  await figure(page, 'Lieferanten, überfällig').click();
  // Before the read answers, the controls show the choice and no customer stands under „Lieferanten“.
  await expect(filter(page, 'Offen bei: Lieferanten')).toBeVisible();
  await expect(filter(page, 'Frist: Überfällig')).toBeVisible();
  await expect(main(page).getByText('Familie Petersen')).toHaveCount(0);
  await expect(main(page).getByRole('status', { name: 'Offene Posten werden geladen' })).toBeVisible();
  expect(await request(page)).toBe('/ui-contracts?bei=lieferanten&frist=ueberfaellig');
  await commit(page);
  await expect(page.getByRole('row')).toHaveCount(2);
  await expect(main(page).getByText('6 offene Posten bei Lieferanten, 1 überfällig')).toBeVisible();

  await page.getByRole('button', { name: 'Offen bei: Lieferanten entfernen' }).click();
  await filter(page, 'Frist: Überfällig').click();
  await page.getByRole('dialog').getByRole('radio', { name: 'Alle' }).click();
  await page.keyboard.press('Escape');
  await expect(filter(page, 'Frist: Alle')).toBeVisible();
  await commit(page);
  const search = page.getByRole('textbox', { name: 'Offene Posten durchsuchen' });
  await expect(search).toHaveAttribute('placeholder', 'Nummer, Kunde…');
  await search.fill('Familie ');
  await expect.poll(() => request(page)).toBe('/ui-contracts?q=Familie+');
  await commit(page);
  await expect(page.getByRole('row')).toHaveCount(3);
  await expect(search).toHaveValue('Familie ');
  await search.pressSequentially('petersen');
  await figure(page, 'Kunden, überfällig').focus();
  await expect.poll(() => request(page)).toBe('/ui-contracts?q=Familie+petersen');
  await filter(page, 'Frist: Alle').click();
  await page.getByRole('dialog').getByRole('radio', { name: 'Überfällig' }).click();
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('Familie petersen');
  expect(await request(page)).toBe('/ui-contracts?q=Familie+petersen&frist=ueberfaellig');
  await commit(page);
  await expect(page.getByRole('row')).toHaveCount(2);
  await expect(rowOf(page, 'RE-2026-0136')).toBeVisible();

  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?bei=lieferanten', true));
  await expect(filter(page, 'Offen bei: Lieferanten')).toBeVisible();
  await expect(filter(page, 'Frist: Alle')).toBeVisible();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('row')).toHaveCount(7);
});

test('the pager keeps the filters, and a new filter starts on the first page', async ({ page }) => {
  await open(page);
  await change(page, { total: 120 });
  await page.getByRole('button', { name: 'Weiter', exact: true }).click();
  expect(await request(page)).toBe('/ui-contracts?page=2');
  await commit(page);
  await figure(page, 'Kunden, überfällig').click();
  expect(await request(page)).toBe('/ui-contracts?frist=ueberfaellig');
});

test('Weiter keeps the side, deadline and search together', async ({ page }) => {
  await open(page);
  await change(page, { total: 120 });
  const address = '/ui-contracts?bei=lieferanten&frist=ueberfaellig&q=K%C3%A4ltebedarf';
  await commit(page, address);
  await expect(rowOf(page, '2026-4410')).toBeVisible();
  await page.getByRole('button', { name: 'Weiter', exact: true }).click();
  expect(await request(page)).toBe(`${address}&page=2`);
});

test("another session's payment leaves the list without a reload", async ({ page }) => {
  await open(page);
  await expect(rowOf(page, 'RE-2026-0136')).toBeVisible();
  await page.evaluate(() => {
    const world = window.uiContractOpenItems;
    world.customers = world.customers.filter((item) => item.number !== 'RE-2026-0136');
    world.figures.customer = { openCents: 1231174, overdueCents: 428400, itemCount: 6, overdueCount: 2 };
    window.dispatchEvent(new CustomEvent('ui-contract:realtime', { detail: 'open_item_signals' }));
  });
  await expect(rowOf(page, 'RE-2026-0136')).toHaveCount(0);
  await expect(figure(page, 'Offen bei Kunden')).toContainText('12.312 €');
  await expect(main(page).getByText('6 offene Posten bei Kunden, 2 überfällig')).toBeVisible();
});

test('an empty list says why it is empty and offers only what helps', async ({ page }) => {
  await open(page);
  const results = region(page, 'results');
  const none = { openCents: 0, overdueCents: 0, itemCount: 0, overdueCount: 0 };
  await change(page, { customers: [], suppliers: [], figures: { customer: none, supplier: none } });
  await expect(results).toContainText('Keine offenen Posten');
  await expect(results).toContainText('Bei Rechnungen an Kunden ist nichts mehr offen.');
  await expect(results.getByRole('button')).toHaveCount(0);
  await commit(page, '/ui-contracts?bei=lieferanten');
  await expect(results).toContainText('Bei freigegebenen Lieferantenrechnungen ist nichts mehr offen.');

  await commit(page, '/ui-contracts?frist=ueberfaellig');
  await expect(results).toContainText('Nichts überfällig');
  await expect(results).toContainText('Keine Rechnung an Kunden ist überfällig.');
  await results.getByRole('button', { name: 'Alle anzeigen' }).click();
  expect(await request(page)).toBe('/ui-contracts?');
  await commit(page, '/ui-contracts?bei=lieferanten&frist=ueberfaellig');
  await expect(results).toContainText('Keine freigegebene Lieferantenrechnung ist überfällig.');

  await commit(page, '/ui-contracts?bei=lieferanten&frist=ueberfaellig&q=xyz');
  await expect(results).toContainText('Keine offenen Posten gefunden');
  await results.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  expect(await request(page)).toBe('/ui-contracts?bei=lieferanten');

  await change(page, { hasAny: false });
  await commit(page, '/ui-contracts');
  await expect(results).toContainText('Noch keine offenen Posten');
  await expect(results).toContainText(
    'Sobald du eine Rechnung ausstellst, steht sie hier, bis sie bezahlt ist.',
  );
  await commit(page, '/ui-contracts?bei=lieferanten');
  await expect(results).toContainText('Es gibt noch keine freigegebenen Rechnungen von Lieferanten.');
  await expect(results.getByRole('button')).toHaveCount(0);
});

test('a failed refresh keeps each region until its own retry succeeds', async ({ page }) => {
  await open(page);
  const figures = region(page, 'figures');
  const results = region(page, 'results');
  const retry = (area: Locator) => area.getByRole('button', { name: 'Erneut versuchen' });
  await expect(figure(page, 'Offen bei Kunden')).toContainText('12.865 €');
  await expect(rowOf(page, 'RE-2026-0131')).toBeVisible();
  await change(page, { failed: ['figures'] });
  await expect(figures.getByRole('status')).toContainText('nicht aktualisiert');
  await expect(figures.locator('[inert]')).toContainText('12.865 €');
  await expect(main(page).getByText('7 offene Posten bei Kunden, 3 überfällig')).toBeVisible();
  await expect(rowOf(page, 'RE-2026-0131')).toBeVisible();
  await page.evaluate(() => {
    const world = window.uiContractOpenItems;
    world.failed = [];
    world.figures.customer = { openCents: 1231174, overdueCents: 428400, itemCount: 6, overdueCount: 2 };
    world.customers = world.customers.filter((item) => item.number !== 'RE-2026-0136');
  });
  await retry(figures).click();
  await expect(figure(page, 'Offen bei Kunden')).toContainText('12.312 €');
  await expect(main(page).getByText('6 offene Posten bei Kunden, 2 überfällig')).toBeVisible();
  await change(page, { failed: ['list'] });
  await expect(results.getByRole('status')).toContainText('nicht aktualisiert');
  await expect(results.locator('[inert]')).toContainText('RE-2026-0131');
  await expect(results).not.toContainText('RE-2026-0136');
  await expect(figure(page, 'Offen bei Kunden')).toBeVisible();
  await page.evaluate(() => {
    window.uiContractOpenItems.failed = [];
  });
  await retry(results).click();
  await expect(rowOf(page, 'RE-2026-0131')).toBeVisible();
  await expect(retry(results)).toHaveCount(0);
});

test('a stale list keeps the controls and never supplies rows to a different query', async ({ page }) => {
  await open(page);
  const results = region(page, 'results');
  await change(page, { total: 120 });
  await expect(page.getByRole('button', { name: 'Weiter', exact: true })).toBeVisible();
  await change(page, { failed: ['list'] });
  await expect(results.locator('[inert]')).toContainText('RE-2026-0131');
  await expect(page.getByRole('textbox', { name: 'Offene Posten durchsuchen' })).toBeEditable();
  await expect(page.getByRole('button', { name: 'Weiter', exact: true })).toBeEnabled();
  await filter(page, 'Frist: Alle').click();
  await page.getByRole('dialog').getByRole('radio', { name: 'Überfällig' }).click();
  await page.keyboard.press('Escape');
  await commit(page);
  await expect(results.getByRole('alert')).toContainText('Offene Posten konnten nicht geladen werden');
  await expect(results).not.toContainText('RE-2026-0131');
  await expect(results.locator('[data-stale]')).toHaveCount(0);
});

test('a failed refresh marks an empty result as stale too', async ({ page }) => {
  await open(page);
  const results = region(page, 'results');
  await commit(page, '/ui-contracts?q=xyz');
  await expect(results).toContainText('Keine offenen Posten gefunden');
  await change(page, { failed: ['list'] });
  await expect(results.getByRole('status')).toContainText('nicht aktualisiert');
  await expect(results.locator('[inert]')).toContainText('Keine offenen Posten gefunden');
});

test('a new organization gets first-read errors and retries without the previous data', async ({ page }) => {
  await open(page);
  await change(page, { organization: 'second', failed: ['figures'] });
  await expect(main(page)).not.toContainText('12.865 €');
  await expect(page.getByRole('row')).toHaveCount(8);
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(region(page, 'figures').getByRole('alert')).toBeVisible();
  await page.evaluate(() => {
    window.uiContractOpenItems.failed = [];
  });
  await region(page, 'figures').getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(figure(page, 'Offen bei Kunden')).toBeVisible();

  await change(page, { organization: 'third', failed: ['list'] });
  await expect(main(page)).not.toContainText('RE-2026-0131');
  await expect(figure(page, 'Offen bei Kunden')).toBeVisible();
  await expect(region(page, 'results').getByRole('alert')).toContainText(
    'Offene Posten konnten nicht geladen werden',
  );
  await change(page, { organization: 'fourth', failed: ['list', 'figures'] });
  await expect(region(page, 'figures')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(1);
  await page.evaluate(() => {
    window.uiContractOpenItems.failed = [];
  });
  await region(page, 'results').getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByRole('row')).toHaveCount(8);
});

test('on a phone the whole row opens the invoice, and the filters open in a sheet', async ({ page }) => {
  await open(page, 375);
  const row = page.getByRole('link', { name: /RE-2026-0131/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText('2.380,00 €');
  await expect(row).toContainText('fällig 04.12.2026');
  await expect(row).toContainText('Rechnung über 4.760,00 €');
  await expect(row).toContainText('24 Tage überfällig');
  // The call is on the invoice, one tap further.
  await expect(main(page).getByText('0555 01 20 31').filter({ visible: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('dialog').getByRole('radio', { name: 'Lieferanten' }).click();
  await page.getByRole('button', { name: 'Ergebnisse anzeigen' }).click();
  await commit(page);
  await expect(page.getByRole('button', { name: 'Filter 1' })).toBeVisible();
  await expect(main(page).getByText('Skonto bis 30.12.2026').filter({ visible: true })).toBeVisible();
  const id = await page.evaluate(
    () => window.uiContractOpenItems.suppliers.find((item) => item.number === 'NL-204518')?.id,
  );
  await expect(region(page, 'results').getByRole('link', { name: /NL-204518/ })).toHaveAttribute(
    'href',
    `/rechnungen/eingang/${id}`,
  );
});

for (const width of [375, 768, 1280])
  for (const side of ['', '?bei=lieferanten'])
    test(`at ${width} px the loading page holds every place (${side || 'customers'})`, async ({ page }) => {
      await open(page, width);
      await commit(page, `/ui-contracts${side}`);
      if (side)
        await expect(page.getByRole('button', { name: 'Offen bei: Lieferanten entfernen' })).toBeVisible();
      const places = async () => {
        const boxes = await Promise.all(
          ['header', 'figures', 'tools', 'results'].map((name) => region(page, name).boundingBox()),
        );
        return boxes.map((box) => box && [box.x, box.y, box.width].map(Math.round));
      };
      const ready = await places();
      await change(page, { loading: true });
      await expect(region(page, 'figures').getByRole('button')).toHaveCount(0);
      expect(await places()).toEqual(ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
