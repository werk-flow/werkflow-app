import { expect, test, type Locator, type Page } from '@playwright/test';
import { answerFieldEditor, fieldEditorLoads, holdFieldEditor, openContractFixture } from './open-fixture';

const KIM = '81000000-0000-4000-8000-000000000001';

const list = (page: Page) => page.getByRole('region', { name: 'Aktuelle Aufträge und Projekte' });
const strip = (page: Page) => list(page).getByRole('tablist', { name: 'Status' });
/** One filter's own button, never its chip „… entfernen“. */
const filter = (section: Locator, label: string) =>
  section.getByRole('button', { name: new RegExp(`^${label}: (?!.* entfernen$)`) });
const requests = (page: Page) => page.evaluate(() => window.listNavigationContract.requests);

/** Answers the newest request as the server would, and waits until the page shows its address. */
async function settle(page: Page): Promise<URLSearchParams> {
  const request = (await requests(page)).at(-1);
  if (!request) throw new Error('expected a request of the job list');
  await page.evaluate((href) => window.listNavigationContract.commit(href), request);
  const { search, searchParams } = new URL(request, 'http://localhost');
  await expect.poll(() => page.evaluate(() => window.listNavigationContract.drawn)).toBe(search);
  return searchParams;
}

/** The labels of a strip from left to right, counts left out. */
function drawnOrder(tabs: Locator): Promise<string[]> {
  return tabs.evaluateAll((items) =>
    items
      .map((item) => ({ left: item.getBoundingClientRect().left, text: item.textContent }))
      .sort((first, second) => first.left - second.left)
      .map(({ text }) => text.replace(/\d+$/, '')),
  );
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-26T10:00:00Z') });
});

for (const width of [1280, 375]) {
  const phone = width === 375;
  const name = phone ? 'Filter' : 'Termin';
  test(`job filter fields keep their space and take focus after a slow download at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'job-list-filters', { stylesheet: true });
    await holdFieldEditor(page);
    const trigger = phone ? list(page).getByRole('button', { name }) : filter(list(page), name);
    await trigger.focus();
    expect(await fieldEditorLoads(page)).toBe(1);
    await trigger.press('Enter');
    const layer = page.getByRole('dialog', { name });
    const first = phone
      ? layer.getByRole('combobox', { name: 'Monteur' })
      : layer.getByRole('group', { name: 'Datum von' });
    const placeholders = layer.locator('[data-slot="skeleton"]:visible');
    await expect(layer).toBeVisible();
    await expect(placeholders).not.toHaveCount(0);
    await expect(first).toHaveCount(0);
    // The sheet starts on its close button, which stays; the popover holds the focus for its field.
    const start = phone ? layer.getByRole('button', { name: 'Schließen' }) : layer;
    await expect(start).toBeFocused();
    const height = () => layer.evaluate((element) => element.scrollHeight);
    const waiting = await height();
    await answerFieldEditor(page, true);
    await expect(first).toBeVisible();
    await expect(phone ? start : first).toBeFocused();
    await expect(layer.locator('[data-slot="skeleton"]')).toHaveCount(0);
    expect(await height()).toBe(waiting);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    expect(await fieldEditorLoads(page)).toBe(1);
  });

  test(`job filter fields offer one retry after a failed download at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'job-list-filters', { stylesheet: true });
    await holdFieldEditor(page);
    const trigger = phone ? list(page).getByRole('button', { name }) : filter(list(page), 'Monteur');
    await trigger.hover();
    expect(await fieldEditorLoads(page)).toBe(1);
    await trigger.click();
    const layer = page.getByRole('dialog', { name: phone ? name : 'Monteur' });
    await expect(layer).toBeVisible();
    await answerFieldEditor(page, false);
    await expect(layer.getByRole('alert')).toContainText('Filter konnten nicht geladen werden');
    const retry = layer.getByRole('button', { name: 'Erneut versuchen' });
    await expect(phone ? layer.getByRole('button', { name: 'Schließen' }) : retry).toBeFocused();
    await retry.press('Enter');
    expect(await fieldEditorLoads(page)).toBe(2);
    await answerFieldEditor(page, true);
    await expect(layer.getByRole('combobox', { name: 'Monteur' })).toBeFocused();
    await expect(layer.getByRole('alert')).toHaveCount(0);
  });
}

test('a retry started by hovering another filter keeps focus in the open popover', async ({ page }) => {
  await openContractFixture(page, 'job-list-filters', { stylesheet: true });
  await holdFieldEditor(page);
  await filter(list(page), 'Monteur').click();
  const layer = page.getByRole('dialog', { name: 'Monteur' });
  await expect(layer).toBeFocused();
  await answerFieldEditor(page, false);
  await expect(layer.getByRole('button', { name: 'Erneut versuchen' })).toBeFocused();

  await filter(list(page), 'Termin').hover();
  expect(await fieldEditorLoads(page)).toBe(2);
  await expect(layer).toBeFocused();
  await answerFieldEditor(page, true);
  await expect(layer.getByRole('combobox', { name: 'Monteur' })).toBeFocused();
});

test('typing shows at once, asks once after 250 ms and keeps a trailing space', async ({ page }) => {
  await openContractFixture(page, 'job-list-filters');
  await page.clock.pauseAt(new Date('2026-12-26T10:01:00Z'));
  const search = list(page).getByRole('textbox', { name: 'Aufträge durchsuchen' });
  await search.pressSequentially('Bad ');
  await expect(search).toHaveValue('Bad ');
  await page.clock.runFor(249);
  expect(await requests(page)).toEqual([]);
  await page.clock.runFor(1);
  expect((await settle(page)).get('active_q')).toBe('Bad ');
  await expect(search).toHaveValue('Bad ');
  await search.pressSequentially('Müller');
  await expect(search).toHaveValue('Bad Müller');
  // The reset drops the waiting search and empties the field in the same frame.
  await list(page).getByRole('button', { name: 'Zurücksetzen', exact: true }).click();
  await expect(search).toHaveValue('');
  expect((await settle(page)).has('active_q')).toBe(false);
  await page.clock.runFor(1_000);
  expect(await requests(page)).toHaveLength(2);
});

test('the date filter opens its calendar on demand and applies the chosen day', async ({ page }) => {
  await openContractFixture(page, 'job-list-filters', { stylesheet: true });
  await filter(list(page), 'Termin').click();
  const from = page.getByRole('group', { name: 'Datum von' });
  await expect(page.getByRole('grid')).toHaveCount(0);
  await from.getByRole('button', { name: 'Kalender öffnen' }).click();
  await page
    .getByRole('grid')
    .getByRole('button', { name: /23\. Dezember 2026/ })
    .click();
  await expect(page.getByRole('grid')).toHaveCount(0);
  expect((await settle(page)).get('active_from')).toBe('2026-12-23');
});

test('„Ohne Termin“ and the date bounds replace each other, and each section keeps its own filters', async ({
  page,
}) => {
  await openContractFixture(page, 'job-list-filters', { stylesheet: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(
    (kim) =>
      window.listNavigationContract.commit(
        `/ui-contracts?active_from=2026-12-01&active_to=2026-12-31&active_employees=${kim}&parked_type=jobs`,
      ),
    KIM,
  );
  const dates = filter(list(page), 'Termin');
  await expect(dates).toHaveText('Termin: 01.12.2026 – 31.12.2026');
  await expect(filter(list(page), 'Monteur')).toHaveText('Monteur: Kim Berger');
  await dates.click();
  const popover = page.getByRole('dialog', { name: 'Termin' });
  const undated = popover.getByRole('button', { name: 'Ohne Termin' });
  await undated.click();
  await expect(undated).toHaveAttribute('aria-pressed', 'true');
  await expect(dates).toHaveText('Termin: Ohne Termin');
  const asked = await settle(page);
  expect(Object.fromEntries(asked)).toEqual({
    active_page: '1',
    active_undated: '1',
    active_employees: KIM,
    parked_type: 'jobs',
  });
  // A bound typed into the field ends „Ohne Termin“.
  await popover.getByRole('group', { name: 'Datum von' }).focus();
  await page.keyboard.type('24122026');
  await expect(undated).toHaveAttribute('aria-pressed', 'false');
  const bound = await settle(page);
  expect([bound.get('active_undated'), bound.get('active_from')]).toEqual([null, '2026-12-24']);
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  await expect(dates).toBeFocused();

  await list(page).getByRole('button', { name: 'Termin: 24.12.2026 – … entfernen' }).click();
  await expect(dates).toHaveText('Termin: Alle');
  await list(page).getByRole('button', { name: 'Alle zurücksetzen' }).click();
  await expect(filter(list(page), 'Monteur')).toHaveText('Monteur: Alle');
  expect(Object.fromEntries(await settle(page))).toEqual({ active_page: '1', parked_type: 'jobs' });
  const parked = page.getByRole('region', { name: 'Parkplatz' });
  const search = await parked.getByRole('textbox').boundingBox();
  const worker = await filter(parked, 'Monteur').boundingBox();
  if (!search || !worker) throw new Error('The parked section needs a search and filters.');
  expect(worker.y).toBeGreaterThanOrEqual(search.y + search.height);
  await expect(filter(parked, 'Typ')).toHaveText('Typ: Nur Aufträge');
  await filter(parked, 'Termin').click();
  await expect(popover).toBeVisible();
  await expect(popover.getByRole('button', { name: 'Ohne Termin' })).toHaveCount(0);
});

test('the tab and the open archive that a link set stay while a search is pending', async ({ page }) => {
  await openContractFixture(page, 'job-list-filters');
  const tab = (name: string) => strip(page).getByRole('tab', { name: new RegExp(`^${name}`) });
  const archive = page.getByRole('region', { name: 'Archiv' });
  await tab('Unterbrochen').click();
  await expect(tab('Unterbrochen')).toHaveAttribute('aria-selected', 'true');
  expect((await settle(page)).get('active_status')).toBe('interrupted');
  await page.evaluate(() =>
    window.listNavigationContract.commit('/ui-contracts?archived_q=bad&archived_open=1'),
  );
  await expect(tab('Alle')).toHaveAttribute('aria-selected', 'true');

  const search = archive.getByRole('textbox');
  await search.press('ControlOrMeta+ArrowRight');
  await search.pressSequentially('ewanne');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('badewanne');
  await expect(tab('Alle')).toHaveAttribute('aria-selected', 'true');
  await page.clock.runFor(250);
  expect(Object.fromEntries(await settle(page))).toMatchObject({
    archived_q: 'badewanne',
    archived_open: '1',
  });

  // The heading still closes it at once, before the server answers.
  await archive.getByRole('button', { name: /^Archiv/ }).click();
  await expect(search).toHaveCount(0);
  expect((await settle(page)).has('archived_open')).toBe(false);
});

test('a phone keeps every filter in one sheet with its count', async ({ page }) => {
  await openContractFixture(page, 'job-list-filters', { stylesheet: true });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?active_undated=1'));
  await expect(filter(list(page), 'Termin')).toBeHidden();
  // The empty search keeps no room for its clear button, and the first letter does not move the text.
  const search = list(page).getByRole('textbox', { name: 'Aufträge durchsuchen' });
  await expect(search).toHaveCSS('padding-right', '12px');
  await expect(search).toHaveCSS('padding-left', '36px');
  await search.fill('B');
  await expect(search).toHaveCSS('padding-right', '36px');
  await expect(search).toHaveCSS('padding-left', '36px');
  // A filter that a link set stays while the search is pending.
  const opener = list(page).getByRole('button', { name: /^Filter/ });
  await expect(opener).toHaveText('Filter1');
  await search.fill('');
  await opener.click();
  const sheet = page.getByRole('dialog', { name: 'Filter' });
  for (const label of ['Monteur', 'Kunde'])
    await expect(sheet.getByRole('combobox', { name: label })).toBeVisible();
  for (const label of ['Datum von', 'Datum bis'])
    await expect(sheet.getByRole('group', { name: label })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Ohne Termin' })).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByRole('radio', { name: 'Nur Projekte' }).check();
  expect((await settle(page)).get('active_type')).toBe('projekte');
  await sheet.getByRole('button', { name: 'Ergebnisse anzeigen' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(opener).toHaveText('Filter2');
});

const BOTH_CHIPS = '/ui-contracts?active_undated=1&active_type=jobs';

for (const { width, wayOut } of [
  { width: 1280, wayOut: 'Termin' },
  { width: 375, wayOut: 'Filter' },
])
  test(`focus moves on when a chip leaves at ${width} px`, async ({ page }) => {
    await openContractFixture(page, 'job-list-filters', { stylesheet: true });
    await page.setViewportSize({ width, height: 900 });
    // The Parkplatz has its own „Termin“ and „Filter“; the way out stays in the list of the chip.
    const opener = list(page).getByRole('button', { name: new RegExp(`^${wayOut}(?!.* entfernen$)`) });
    const dateChip = list(page).getByRole('button', { name: 'Termin: Ohne Termin entfernen' });
    const typeChip = list(page).getByRole('button', { name: 'Typ: Nur Aufträge entfernen' });
    const showBoth = () => page.evaluate((href) => window.listNavigationContract.commit(href), BOTH_CHIPS);

    await showBoth();
    await dateChip.press('Enter');
    await expect(typeChip).toBeFocused();
    await settle(page);
    await showBoth();
    await typeChip.press('Enter');
    await expect(dateChip).toBeFocused();
    await dateChip.press('Enter');
    await expect(opener).toBeFocused();
    await settle(page);
    await showBoth();
    await list(page).getByRole('button', { name: 'Alle zurücksetzen' }).press('Enter');
    await expect(dateChip).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

for (const { width, order } of [
  { width: 375, order: ['Alle', 'In Ausführung', 'Unterbrochen', 'Nicht begonnen'] },
  { width: 1280, order: ['Alle', 'Nicht begonnen', 'In Ausführung', 'Unterbrochen'] },
]) {
  test(`the status tabs and their placeholders stand in one order at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'job-list-filters', { stylesheet: true });
    const tabs = strip(page).getByRole('tab');
    expect(await drawnOrder(tabs)).toEqual(order);
    const placeholders = page
      .getByRole('region', { name: 'Platzhalter' })
      .locator('[data-pattern-region="strip"] > span');
    expect(await drawnOrder(placeholders)).toEqual(order);
    // The arrow keys keep the desktop order, and the tab they reach scrolls into view.
    await tabs.filter({ hasText: 'Alle' }).focus();
    await page.keyboard.press('ArrowRight');
    const open = tabs.filter({ hasText: 'Nicht begonnen' });
    await expect(open).toBeFocused();
    await settle(page);
    await expect(open).toHaveAttribute('aria-selected', 'true');
    // The strip scrolls in whole pixels while the tab's width is a fraction.
    await expect(open).toBeInViewport({ ratio: 0.99 });
  });
}

// The desktop sidebar starts at 768 px and takes 248 px. PageBody has 24 px padding on each side.
const TABLET = {
  stylesheet: true,
  extraCss: '@media (min-width: 768px) { main { margin-left: 248px; padding: 24px; } }',
};

test('at the narrowest desktop width the strip scrolls and the jump stays in view', async ({ page }) => {
  await openContractFixture(page, 'job-list-filters', TABLET);
  const jump = list(page).getByRole('button', { name: 'Geparkt 4' });
  const measure = () =>
    strip(page).evaluate((element) => ({
      scrolls: element.scrollWidth > element.clientWidth,
      right: element.getBoundingClientRect().right,
    }));
  await page.setViewportSize({ width: 640, height: 900 });
  await expect(jump).toBeInViewport({ ratio: 1 });
  // The tabs have their own row. The narrowest strip is where the desktop sidebar appears.
  expect((await measure()).scrolls).toBe(false);
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(jump).toBeInViewport({ ratio: 1 });
  expect((await measure()).scrolls).toBe(true);
  // With room it follows the last tab by the strip's own gap.
  for (const width of [1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const wide = await measure();
    expect(wide.scrolls).toBe(false);
    expect(((await jump.boundingBox())?.x ?? 0) - wide.right).toBeCloseTo(20, 0);
    const search = await list(page).getByRole('textbox').boundingBox();
    const tabs = await strip(page).boundingBox();
    if (!search || !tabs) throw new Error('Missing tabs or search');
    expect(search.x).toBeGreaterThan(tabs.x + tabs.width);
    expect(search.y).toBeLessThan(tabs.y + tabs.height);
  }
  await page.setViewportSize({ width: 375, height: 900 });
  await expect(jump).toBeHidden();
});

test('at 768 px the status strip gets a full row above search while loading and after every selection', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openContractFixture(page, 'job-list-filters', TABLET);
  const positions = (region: Locator) =>
    region.evaluate((node) => {
      const tools = node.querySelector('[data-pattern-region="tools"]')?.getBoundingClientRect();
      const tabs = node.querySelector('[data-pattern-region="tabs"]')?.getBoundingClientRect();
      if (!tools || !tabs) throw new Error('Missing search or status strip');
      return {
        fullWidth: tabs.width === node.getBoundingClientRect().width,
        gap: tools.top - tabs.bottom,
        height: tabs.height,
      };
    });
  const ready = await positions(list(page));
  expect(ready.fullWidth).toBe(true);
  expect(ready.gap).toBeGreaterThan(0);
  expect(await positions(page.getByRole('region', { name: 'Platzhalter' }))).toEqual(ready);
  const tabs = strip(page).getByRole('tab');
  await tabs.filter({ hasText: 'Alle' }).focus();
  for (const label of ['Nicht begonnen', 'In Ausführung', 'Unterbrochen', 'Alle']) {
    await page.keyboard.press('ArrowRight');
    const active = tabs.filter({ hasText: label });
    await expect(active).toHaveAttribute('aria-selected', 'true');
    await expect(active).toBeInViewport({ ratio: 0.99 });
    await settle(page);
  }
});

test('other list toolbars keep their tabs and search fields usable at 768 px', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openContractFixture(page, 'other-list-toolbars', TABLET);
  const strip = page.getByRole('tablist', { name: 'Anfragestatus' });
  const tabs = await strip.boundingBox();
  const box = await page.getByRole('textbox', { name: 'Anfragen durchsuchen' }).boundingBox();
  if (!tabs || !box) throw new Error('Missing tabs or search');
  expect(tabs.y + tabs.height).toBeLessThan(box.y);
  await expect(strip.getByRole('tab', { selected: true })).toBeInViewport({ ratio: 1 });

  const invoices = page.getByRole('textbox', { name: 'Rechnungen durchsuchen' });
  const status = page
    .getByRole('region', { name: 'Rechnungsliste' })
    .getByRole('button', { name: 'Status: Alle', exact: true });
  await expect(invoices).toBeInViewport({ ratio: 1 });
  await expect(status).toBeInViewport({ ratio: 1 });
  const searchBox = await invoices.boundingBox();
  const button = await status.boundingBox();
  if (!searchBox || !button) throw new Error('Missing invoice search or filter');
  // The width of the machine's font decides whether the filter fits beside the search or takes the next line.
  const beside = button.x >= searchBox.x + searchBox.width;
  const below = button.y >= searchBox.y + searchBox.height;
  expect(beside || below).toBe(true);

  // The offer list has its status and customer filters beside search.
  const offers = page.getByRole('region', { name: 'Angebotsliste' });
  for (const name of [/^Status/, /^Kunde/])
    await expect(offers.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('textbox', { name: 'Angebote durchsuchen' })).toBeInViewport({ ratio: 1 });
});
