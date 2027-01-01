import { expect, test, type Locator, type Page } from '@playwright/test';

import { expectNoAxeViolations } from '../audit/support/axe';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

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
    'Buchhaltung',
  ]);
  await expect(page.getByRole('link', { name: 'Offene Posten', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('columnheader')).toHaveText([
    'Kunde',
    'Rechnungsnummer',
    'Frist',
    'Offen',
    'Aktion',
  ]);

  const partPaid = rowOf(page, 'RE-2026-0131').getByRole('cell');
  await expect(partPaid).toHaveText([
    'Gaststätte Alter Hafen0555 01 20 31',
    'RE-2026-0131',
    '04.12.202624 Tage überfällig',
    '2.380,00 €von 4.760,00 €',
    'Zahlung erfassen',
  ]);
  expect(await rowOf(page, 'RE-2026-0131').textContent()).toContain('2.380,00\u00a0€von 4.760,00\u00a0€');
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
    'Zahlung erfassen',
  ]);
  await expect(rowOf(page, 'RE-2026-0139').getByRole('cell')).toHaveText([
    'Familie Öztürk',
    'RE-2026-0139Storniert',
    'Guthaben',
    '-321,30 €',
    'Erstattung erfassen',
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
  await expect(page.getByRole('columnheader')).toHaveText([
    'Lieferant',
    'Rechnungsnummer',
    'Frist',
    'Offen',
    'Aktion',
  ]);
  await expect(rowOf(page, 'NL-204518').getByRole('cell')).toHaveText([
    'Nordlicht Haustechnik-Großhandel GmbHGutschrift über 146,37 € erwartet',
    'NL-204518',
    '01.01.2027Skontofrist, fällig 17.01.2027',
    '1.487,50 €',
    'Zahlung erfassen',
  ]);
  await expect(rowOf(page, '2026-4410').getByRole('cell')).toHaveText([
    'Kältebedarf Sonnwald GmbH',
    '2026-4410',
    '23.12.20265 Tage überfällig',
    '412,93 €',
    'Zahlung erfassen',
  ]);
  await expect(rowOf(page, 'GS-30098').getByRole('cell')).toHaveText([
    'Nordlicht Haustechnik-Großhandel GmbH',
    'GS-30098Gutschrift',
    'Guthaben',
    '-214,20 €',
    'Verrechnen',
  ]);

  const rows = page.getByRole('row');
  const id = await page.evaluate(
    () => window.uiContractOpenItems.suppliers.find((item) => item.number === 'NL-204377')?.id,
  );
  await expect(rowOf(page, 'NL-204377').getByRole('link')).toHaveAttribute(
    'href',
    `/rechnungen/eingang/${id}`,
  );
  await expect(rows.getByRole('button')).toHaveCount(6);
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
        reducibleCents: 0,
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
    '',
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
  await expect(filter(page, 'Frist: Alle')).toBeFocused();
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

test('phone rows offer no payment or refund button', async ({ page }) => {
  await open(page, 375);
  for (const side of ['kunden', 'lieferanten']) {
    await commit(page, '/ui-contracts?bei=' + side);
    await expect(
      region(page, 'results')
        .getByText(side === 'kunden' ? 'RE-2026-0131' : 'GS-30098', { exact: true })
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(region(page, 'results').getByRole('button')).toHaveCount(0);
  }
});

test('payment and refund controls keep phone touch targets when the open dialog narrows', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-28T12:00:00Z'));
  await open(page, 768);
  for (const number of ['RE-2026-0147', 'RE-2026-0139']) {
    // Phone rows open the invoice, so open the dialog before narrowing the viewport.
    await page.setViewportSize({ width: 768, height: 812 });
    await rowOf(page, number).getByRole('button').click();
    const dialog = page.getByRole('dialog');
    const amount = dialog.getByRole('textbox', { name: 'Betrag' });
    const day = dialog.getByRole('group', { name: 'Gezahlt am' });
    await expect(amount).toHaveCSS('height', '36px');
    await expect(day).toHaveCSS('height', '36px');
    await page.setViewportSize({ width: 375, height: 812 });
    if (number === 'RE-2026-0147') {
      await amount.fill('5831,00');
      const terms = dialog.getByText(/Vereinbart sind/);
      await expect(terms).toBeVisible();
      expect(await terms.textContent()).toContain('119,00\u00a0€.');
      await expect(dialog.getByRole('radiogroup')).toHaveCSS('height', '44px');
      await dialog.getByRole('radio', { name: 'Nachlass' }).check();
      await expect(dialog.getByRole('textbox', { name: 'Grund' })).toHaveCSS('height', '44px');
    }
    await expect(amount).toHaveCSS('height', '44px');
    await expect(day).toHaveCSS('height', '44px');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

const calls = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.map((c) => c.input));
/** Another person's entry came first: the server refuses the write and names the amounts of now. */
async function refuseAsOutdated(page: Page, now: { openCents: number; creditCents: number }) {
  await page.evaluate((balance) => {
    window.changedBalance = { ...balance, reducibleCents: 595000, skontoCents: 0 };
  }, now);
  await answerHeldWrite(page, 'open_amount_changed');
}
for (const width of [768, 1280]) {
  test(`payment at ${width}: the agreed rest, one write on double click and the same retry after refusal`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-12-28T12:00:00Z'));
    await open(page, width);
    await rowOf(page, 'RE-2026-0147').getByRole('button', { name: 'Zahlung erfassen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Zahlung erfassen' });
    const amount = dialog.getByRole('textbox', { name: 'Betrag' });
    await expect(amount).toHaveValue('5.950,00');
    await expect(dialog.getByRole('radio')).toHaveCount(0);
    await amount.fill('5831,00');
    await expect(dialog.getByRole('radio', { name: 'Skonto' })).toBeChecked();
    // Playwright's text matchers normalize a non-breaking space to an ordinary one.
    const terms = dialog.getByText('Vereinbart sind 2 % Skonto bis 29.12.2026, das sind 119,00 €.');
    await expect(terms).toBeVisible();
    expect(await terms.textContent()).toContain('119,00\u00a0€.');
    await amount.fill('5800,00');
    await expect(dialog.getByRole('radio', { name: 'Bleibt offen' })).toBeChecked();
    await dialog.getByRole('radio', { name: 'Nachlass' }).check();
    const save = dialog.getByRole('button', { name: 'Zahlung erfassen' });
    await save.click();
    const reason = dialog.getByRole('textbox', { name: 'Grund' });
    await expect(reason).toBeFocused();
    await reason.fill('Kulanz');
    await save.dblclick();
    await expectHeldWrite(page, 'payment');
    await expect(amount).toBeDisabled();
    await expect(dialog).toBeVisible();
    const sent = await calls(page);
    expect(sent).toEqual([
      expect.objectContaining({
        kind: 'reduction',
        reason: 'Kulanz',
        amountCents: 580000,
        expectedOpenCents: 595000,
        day: '2026-12-28',
        attemptKey: expect.any(String),
      }),
    ]);
    await refuseAsOutdated(page, { openCents: 590000, creditCents: 0 });
    await expect(dialog.getByText(/Der offene Betrag hat sich geändert/)).toBeVisible();
    await expect(dialog).toContainText('Offen sind 5.900,00 €.');
    await expect(amount).toHaveValue('5800,00');
    await expect(reason).toHaveValue('Kulanz');
    await save.click();
    await expectHeldWrite(page, 'payment', 'payment');
    expect(await calls(page)).toEqual([...sent, { ...Object(sent[0]), expectedOpenCents: 590000 }]);
    await answerHeldWrite(page, null);
    await expect(dialog).toHaveCount(0);
  });

  test(`supplier credit at ${width}: only a credit with no matching invoice offers a refund`, async ({
    page,
  }) => {
    await open(page, width);
    await commit(page, '/ui-contracts?bei=lieferanten');
    const credit = rowOf(page, 'GS-30098');
    await expect(credit).toBeVisible();
    await credit.getByRole('button', { name: 'Verrechnen' }).click();
    await expect(page.getByRole('dialog')).toHaveAccessibleName('Gutschrift verrechnen');
    await page.keyboard.press('Escape');
    await change(page, {
      suppliers: await page.evaluate(() =>
        window.uiContractOpenItems.suppliers
          .filter((row) => row.number === 'GS-30098')
          .map((row) => ({ ...row, setOffInvoiceCount: 0 })),
      ),
    });
    await credit.getByRole('button', { name: 'Erstattung erfassen' }).click();
    const refund = page.getByRole('dialog', { name: 'Erstattung erfassen' });
    expect(await refund.textContent()).toContain('214,20\u00a0€ Guthaben.');
    await expect(refund.getByRole('textbox', { name: 'Betrag' })).toHaveValue('214,20');
    await refund.getByRole('button', { name: 'Erstattung erfassen' }).click();
    await expectHeldWrite(page, 'payment');
    expect((await calls(page)).at(-1)).toMatchObject({
      kind: 'refund',
      side: 'supplier',
      amountCents: 21420,
      expectedBalanceCents: -21420,
    });
    await refuseAsOutdated(page, { openCents: 0, creditCents: 5000 });
    await expect(refund.getByText(/Das Guthaben hat sich geändert/)).toBeVisible();
    await expect(refund).toContainText('50,00 € Guthaben.');
    const amount = refund.getByRole('textbox', { name: 'Betrag' });
    await expect(amount).toHaveValue('214,20');
    await expect(refund).toContainText('Die Erstattung ist höher als das Guthaben.');
    await amount.fill('50');
    await refund.getByRole('button', { name: 'Erstattung erfassen' }).click();
    await expectHeldWrite(page, 'payment', 'payment');
    expect((await calls(page)).at(-1)).toMatchObject({
      kind: 'refund',
      amountCents: 5000,
      expectedBalanceCents: -5000,
    });
    await answerHeldWrite(page, null);
    await expect(refund).toHaveCount(0);
  });
}
test('a payment stays a payment when the entry before it left a credit', async ({ page }) => {
  await open(page);
  await rowOf(page, 'RE-2026-0147').getByRole('button', { name: 'Zahlung erfassen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Zahlung erfassen' });
  const save = dialog.getByRole('button', { name: 'Zahlung erfassen' });
  await save.click();
  await expectHeldWrite(page, 'payment');
  await refuseAsOutdated(page, { openCents: 0, creditCents: 100 });
  await expect(dialog).toContainText('1,00 € Guthaben.');
  await save.click();
  await expectHeldWrite(page, 'payment', 'payment');
  expect((await calls(page)).at(-1)).toMatchObject({
    kind: 'payment',
    amountCents: 595000,
    expectedBalanceCents: -100,
  });
});
async function openSetOff(page: Page) {
  await open(page);
  await commit(page, '/ui-contracts?bei=lieferanten');
  await rowOf(page, 'GS-30098').getByRole('button', { name: 'Verrechnen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gutschrift verrechnen' });
  await expect(dialog.getByRole('radio', { name: /NL-204377: 684,00 € offen/ })).toBeChecked();
  return {
    dialog,
    amount: dialog.getByRole('textbox', { name: 'Betrag' }),
    save: dialog.getByRole('button', { name: 'Verrechnen' }),
  };
}
async function refuseSetOffAsOutdated(page: Page, now: { creditCents: number; openCents: number }) {
  await page.evaluate((amounts) => {
    window.changedAmounts = amounts;
  }, now);
  await answerHeldWrite(page, 'open_amount_changed');
}
test('an outdated set-off keeps the entry, shows both new amounts and counts with them', async ({ page }) => {
  const { dialog, amount, save } = await openSetOff(page);
  await save.click();
  await expectHeldWrite(page, 'offset');
  const [first] = await calls(page);
  expect(first).toMatchObject({ amountCents: 21420, expectedCreditCents: 21420, expectedOpenCents: 68400 });
  await refuseSetOffAsOutdated(page, { creditCents: 5000, openCents: 60000 });
  await expect(
    dialog.getByText(/Das Guthaben oder der offene Rechnungsbetrag hat sich geändert/),
  ).toBeVisible();
  await expect(dialog).toContainText('50,00 € Guthaben.');
  await expect(dialog.getByRole('radio', { name: /NL-204377: 600,00 € offen/ })).toBeChecked();
  await expect(amount).toHaveValue('214,20');
  await expect(dialog).toContainText('Der Betrag ist höher als das Guthaben');
  await amount.fill('50');
  await expect(dialog).toContainText('Danach sind noch 550,00 € auf der Rechnung offen.');
  await save.click();
  await expectHeldWrite(page, 'offset', 'offset');
  expect((await calls(page)).at(-1)).toEqual({
    ...Object(first),
    amountCents: 5000,
    expectedCreditCents: 5000,
    expectedOpenCents: 60000,
  });
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
});
test('a used up invoice leaves the other ones, a used up credit says so and offers no refund', async ({
  page,
}) => {
  const { dialog, amount, save } = await openSetOff(page);
  await save.click();
  await expectHeldWrite(page, 'offset');
  await refuseSetOffAsOutdated(page, { creditCents: 21420, openCents: 0 });
  await expect(dialog.getByRole('radio', { name: /NL-204377: 0,00 € offen/ })).toBeChecked();
  await expect(save).toBeDisabled();
  await expect(save).toHaveAccessibleDescription(
    /^Auf dieser Rechnung ist nichts mehr offen\. Wähle eine andere/,
  );
  await dialog.getByRole('radio', { name: /NL-204518/ }).click();
  await expect(amount).toHaveValue('214,20');
  await save.click();
  await expectHeldWrite(page, 'offset', 'offset');
  expect((await calls(page)).at(-1)).toMatchObject({ expectedCreditCents: 21420, expectedOpenCents: 148750 });
  await expect(dialog.getByRole('button', { name: 'Erstattung erfassen' })).toBeVisible();
  await refuseSetOffAsOutdated(page, { creditCents: 0, openCents: 148750 });
  await expect(dialog).toContainText('0,00 € Guthaben.');
  await expect(dialog.getByRole('button', { name: 'Erstattung erfassen' })).toHaveCount(0);
  await expect(save).toBeDisabled();
  await expect(save).toHaveAccessibleDescription(/^Das Guthaben ist aufgebraucht/);
  await expect(amount).toHaveValue('214,20');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
test('the refund after an outdated set-off starts from the credit that is left', async ({ page }) => {
  const { dialog, save } = await openSetOff(page);
  await save.click();
  await expectHeldWrite(page, 'offset');
  await refuseSetOffAsOutdated(page, { creditCents: 5000, openCents: 0 });
  await dialog.getByRole('button', { name: 'Erstattung erfassen' }).click();
  const refund = page.getByRole('dialog', { name: 'Erstattung erfassen' });
  await expect(refund).toContainText('50,00 € Guthaben.');
  await expect(refund.getByRole('textbox', { name: 'Betrag' })).toHaveValue('50,00');
  await refund.getByRole('button', { name: 'Erstattung erfassen' }).click();
  await expectHeldWrite(page, 'offset', 'payment');
  expect((await calls(page)).at(-1)).toMatchObject({ kind: 'refund', expectedBalanceCents: -5000 });
});
test('supplier Skonto uses the day alone and a larger payment records no reduction', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-28T12:00:00Z'));
  await open(page);
  await commit(page, '/ui-contracts?bei=lieferanten');
  await rowOf(page, '2026/11702').getByRole('button').click();
  const dialog = page.getByRole('dialog');
  const amount = dialog.getByRole('textbox', { name: 'Betrag' });
  await amount.fill('2000');
  await expect(dialog.getByRole('radio', { name: 'Skonto' })).toBeChecked();
  await amount.fill('2150');
  await expect(dialog.getByRole('radio')).toHaveCount(0);
  await amount.press('Enter');
  await expectHeldWrite(page, 'payment');
  expect((await calls(page))[0]).toMatchObject({ kind: 'payment', side: 'supplier', amountCents: 215000 });
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
});

test('after a bounced payment only the reducible rest may be discounted', async ({ page }) => {
  await open(page);
  await change(page, {
    customers: await page.evaluate(() =>
      window.uiContractOpenItems.customers
        .filter((row) => row.number === 'RE-2026-0136')
        .map((row) => ({ ...row, owedCents: 12000, reducibleCents: 11925, openCents: 20000 })),
    ),
  });
  const row = rowOf(page, 'RE-2026-0136');
  await expect(row.getByText('200,00 €')).toBeVisible();
  await row.getByRole('button').click();
  const dialog = page.getByRole('dialog');
  const amount = dialog.getByRole('textbox', { name: 'Betrag' });
  await amount.fill('80,75');
  await expect(dialog.getByRole('radio', { name: 'Skonto' })).toBeVisible();
  await dialog.getByRole('radio', { name: 'Nachlass' }).check();
  await amount.fill('80,74');
  await expect(dialog.getByRole('radio')).toHaveCount(0);
  await expect(dialog.getByRole('textbox', { name: 'Grund' })).toHaveCount(0);
  await amount.press('Enter');
  await expectHeldWrite(page, 'payment');
  expect((await calls(page))[0]).toMatchObject({ kind: 'payment', amountCents: 8074 });
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
});

test('a lost answer asks for a retry in the same dialog with the same attempt key', async ({ page }) => {
  await open(page);
  await rowOf(page, 'RE-2026-0136').getByRole('button').click();
  const dialog = page.getByRole('dialog');
  const save = dialog.getByRole('button', { name: 'Zahlung erfassen' });
  await dialog.getByRole('textbox', { name: 'Betrag' }).fill('100,00');
  await save.click();
  await expectHeldWrite(page, 'payment');
  const sent = await calls(page);
  await answerHeldWrite(page, 'answer_lost');
  await expect(dialog.getByText(/Die Antwort ist ausgeblieben.*in diesem Fenster/)).toBeVisible();
  await save.click();
  await expectHeldWrite(page, 'payment', 'payment');
  expect(await calls(page)).toEqual([...sent, ...sent]);
  await answerHeldWrite(page, null);
  await expect(dialog).toHaveCount(0);
});

test('a Skonto left after reversal is never suggested twice from the row', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-28T12:00:00Z'));
  await open(page);
  await change(page, {
    customers: await page.evaluate(() =>
      window.uiContractOpenItems.customers
        .filter((row) => row.number === 'RE-2026-0147')
        .map((row) => ({ ...row, skontoCents: 11900, reducibleCents: 583100, openCents: 583100 })),
    ),
  });
  const row = rowOf(page, 'RE-2026-0147');
  await expect(row.getByText('5.831,00 €')).toBeVisible();
  await row.getByRole('button').click();
  const amount = page.getByRole('dialog').getByRole('textbox', { name: 'Betrag' });
  await amount.fill('5712');
  await amount.press('Enter');
  await expectHeldWrite(page, 'payment');
  expect((await calls(page))[0]).toMatchObject({ kind: 'payment', amountCents: 571200 });
  await answerHeldWrite(page, null);
});
