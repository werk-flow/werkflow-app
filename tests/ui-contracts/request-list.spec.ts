import { expect, test, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { openContractFixture, openHydrationFixture } from './open-fixture';

// The URL owns the request list. A tab change shows the chosen tab and the
// loading state in the first frame, keeps the current rows until the new URL
// commits, and then shows the server page for that URL.
test('a status tab echoes at once and the list follows the committed URL', async ({ page }) => {
  await openContractFixture(page, 'request-list');
  const table = page.getByRole('table');
  await expect(page.getByRole('navigation', { name: 'Anfragen', exact: true })).toHaveCount(0);
  const closedTab = page.getByRole('tab', { name: 'Geschlossen', exact: true });
  await expect(table.getByRole('link', { name: 'Heizung fällt aus', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Aktiv', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await closedTab.click();
  await expect(closedTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('status', { name: 'Liste wird geladen', exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.listNavigationContract.requests)).toEqual([
    '/ui-contracts?status=geschlossen&page=1',
  ]);
  // The rows stay those of the committed URL until the server page arrives.
  await expect(table.getByRole('link', { name: 'Heizung fällt aus', exact: true })).toBeVisible();

  await page.evaluate(() => {
    const [request] = window.listNavigationContract.requests;
    if (!request) throw new Error('expected a recorded list navigation request');
    window.listNavigationContract.commit(request);
  });
  await expect(page.getByRole('status', { name: 'Liste wird geladen', exact: true })).toHaveCount(0);
  await expect(closedTab).toHaveAttribute('aria-selected', 'true');
  await expect(table.getByRole('link', { name: 'Rückruf zur Abrechnung', exact: true })).toBeVisible();
  await expect(table.getByRole('link', { name: 'Heizung fällt aus', exact: true })).toHaveCount(0);
});

test('wide rows preview the current request while the title links straight to it', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openContractFixture(page, 'request-list', { stylesheet: true });
  const pane = page.getByRole('complementary');
  const table = page.getByRole('table');
  const second = table.getByRole('row', { name: /Wartung bestätigen/ });
  const preview = second.getByRole('button', {
    name: 'Vorschau: Wartung bestätigen, — · Ines Imhof (neu) · Wartung',
    exact: true,
  });
  await expect(pane.getByRole('heading', { name: 'Heizung fällt aus' })).toBeVisible();
  await second.getByText('Normal').click();
  await expect(preview).toHaveAttribute('aria-pressed', 'true');
  await expect(pane.getByRole('link', { name: 'Öffnen' })).toHaveAttribute(
    'href',
    '/anfragen/contract-request-due',
  );
  await expect(second.getByRole('link')).toHaveAttribute('href', '/anfragen/contract-request-due');
  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await expect(preview).toBeFocused();
  await expect(pane).toHaveCount(0);
  await preview.press('Enter');
  await expect(pane.getByRole('heading', { name: 'Wartung bestätigen' })).toBeVisible();
  await page.getByRole('tab', { name: 'Geschlossen' }).click();
  await page.evaluate(() => {
    const [url] = window.listNavigationContract.requests;
    if (!url) throw new Error('expected a status navigation');
    window.listNavigationContract.commit(url);
  });
  await expect(pane.getByRole('heading', { name: 'Rückruf zur Abrechnung' })).toBeVisible();
  await expect(pane.getByText('Wartung bestätigen')).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(table.getByRole('button', { name: /Vorschau/ })).toHaveCount(0);
  await expect(pane).toHaveCount(0);
});

test('a newer request joins the list without replacing the previewed one', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openContractFixture(page, 'request-list', { stylesheet: true });
  const open = page.getByRole('complementary').getByRole('link', { name: 'Öffnen' });
  await open.focus();
  await page.evaluate(() => window.listNavigationContract.commit('?neu=1'));
  await expect(page.getByRole('table').getByRole('link')).toHaveText([
    'Therme tropft',
    'Heizung fällt aus',
    'Wartung bestätigen',
  ]);
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute('href', '/anfragen/contract-request-open');
});

test('a previewed request that leaves the list hands over to the one that takes its place', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openContractFixture(page, 'request-list', { stylesheet: true });
  const pane = page.getByRole('complementary');
  const show = (url: string) => page.evaluate((next) => window.listNavigationContract.commit(next), url);
  await show('?neu=1');
  await expect(pane.getByRole('heading', { name: 'Heizung fällt aus' })).toBeVisible();
  await show('?neu=1&ohne=contract-request-open');
  await expect(pane.getByRole('heading', { name: 'Wartung bestätigen' })).toBeVisible();
  // The last request has no successor, so the one before it follows.
  await show('?neu=1&ohne=contract-request-open&ohne=contract-request-due');
  await expect(pane.getByRole('heading', { name: 'Therme tropft' })).toBeVisible();
  // A closed preview stays closed when its request leaves.
  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await show('?ohne=contract-request-open');
  await expect(page.getByRole('table').getByRole('link')).toHaveText(['Wartung bestätigen']);
  await expect(pane).toHaveCount(0);
});

test('a request preview shows after a narrow window what it showed before', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openContractFixture(page, 'request-list', { stylesheet: true });
  const pane = page.getByRole('complementary');
  const openers = page.getByRole('table').getByRole('button', { name: /^Vorschau:/ });
  const narrowAndWiden = async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(openers).toHaveCount(0);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect(openers).toHaveCount(2);
  };
  await page
    .getByRole('table')
    .getByRole('button', { name: /^Vorschau: Wartung bestätigen/ })
    .click();
  await expect(pane.getByRole('heading', { name: 'Wartung bestätigen' })).toBeVisible();
  await narrowAndWiden();
  await expect(pane.getByRole('heading', { name: 'Wartung bestätigen' })).toBeVisible();
  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await narrowAndWiden();
  await expect(pane).toHaveCount(0);
});

test('a failed request list read keeps the chosen request for the next good one', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openContractFixture(page, 'request-list', { stylesheet: true });
  const pane = page.getByRole('complementary');
  await page
    .getByRole('table')
    .getByRole('button', { name: /^Vorschau: Wartung bestätigen/ })
    .click();
  await expect(pane.getByRole('heading', { name: 'Wartung bestätigen' })).toBeVisible();
  await page.evaluate(() => window.listNavigationContract.commit('?fehler=1'));
  await expect(visibleText(page, 'Die Anfragen konnten nicht geladen werden')).toBeVisible();
  await expect(pane).toHaveCount(0);
  await page.evaluate(() => window.listNavigationContract.commit('?neu=1'));
  await expect(page.getByRole('table').getByRole('link')).toHaveCount(3);
  await expect(pane.getByRole('heading', { name: 'Wartung bestätigen' })).toBeVisible();
});

for (const { read, url, shown } of [
  {
    read: 'an empty',
    url: '?ohne=contract-request-open&ohne=contract-request-due',
    shown: 'Keine Anfragen gefunden',
  },
  { read: 'a failed', url: '?fehler=1', shown: 'Die Anfragen konnten nicht geladen werden' },
])
  test(`a closed preview stays closed over ${read} refresh`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await openContractFixture(page, 'request-list', { stylesheet: true });
    const pane = page.getByRole('complementary');
    const show = (next: string) => page.evaluate((to) => window.listNavigationContract.commit(to), next);
    await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
    await show(url);
    await expect(visibleText(page, shown)).toBeVisible();
    await show('?neu=1');
    await expect(page.getByRole('table').getByRole('link')).toHaveCount(3);
    await expect(pane).toHaveCount(0);
  });

async function openServerList(
  page: Page,
  width: number,
  fixture: 'request-list-hydration' | 'offer-list-hydration' = 'request-list-hydration',
) {
  await page.setViewportSize({ width, height: 900 });
  await openHydrationFixture(page, fixture);
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  await page.addStyleTag({ path: css });
}

for (const { list, fixture, title, cell, ready, href } of [
  {
    list: 'request',
    fixture: 'request-list-hydration',
    title: /Wartung bestätigen/,
    cell: 'Normal',
    ready: 'Anfragen sind bedienbar',
    href: '/anfragen/contract-request-due',
  },
  {
    list: 'offer',
    fixture: 'offer-list-hydration',
    title: /Steigleitungen erneuern/,
    cell: 'Entwurf',
    ready: 'Angebote sind bedienbar',
    href: '/angebote/offer-steigleitung',
  },
] as const)
  for (const width of [1440, 1920])
    for (const target of ['row', 'Vorschau'])
      test(`a ${target} click during hydration ${width === 1440 ? 'opens' : 'previews'} the ${list} at ${width} px`, async ({
        page,
      }) => {
        await openServerList(page, width, fixture);
        const row = page.getByRole('row', { name: title });
        const control =
          target === 'row' ? row.getByText(cell) : row.getByRole('button', { name: /^Vorschau:/ });
        await control.evaluate((element) => {
          if (!(element instanceof HTMLElement)) throw new Error('Expected a clickable row target');
          window.hydrationContract.clickOnLayout = element;
          window.hydrationContract.change();
        });
        await expect(page).toHaveTitle(ready);
        const requests = await page.evaluate(() => window.uiContractServices.navigation);
        if (width === 1440) {
          expect(requests).toEqual([href]);
        } else {
          expect(requests).toEqual([]);
          await expect(page.getByRole('complementary').getByRole('heading', { name: title })).toBeVisible();
        }
      });

test('the preview button stays in the tab order before hydration at 1440 px', async ({ page }) => {
  await openServerList(page, 1440);
  const row = page.getByRole('row', { name: /Wartung bestätigen/ });
  await row.getByRole('link').press('Tab');
  await expect(row.getByRole('button', { name: /^Vorschau:/ })).toBeFocused();
});

// Press the rendered text itself, even when the button passes pointer events through to its wrapper.
for (const [target, text] of [
  ['request number', '—'],
  ['caller', 'Ines Imhof'],
] as const)
  test(`a press on the ${target} survives hydration before release at 1440 px`, async ({ page }) => {
    await openServerList(page, 1440);
    const row = page.getByRole('row', { name: /Wartung bestätigen/ });
    const preview = row.getByRole('button', { name: /^Vorschau:/ });
    const point = await preview.evaluate((button, label) => {
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const start = node.textContent?.indexOf(label) ?? -1;
        if (start < 0) continue;
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + label.length);
        const rect = range.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }
      throw new Error(`Missing request ${label}`);
    }, text);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.evaluate(() => window.hydrationContract.change());
    await expect(page).toHaveTitle('Anfragen sind bedienbar');
    await expect(preview).toHaveCount(0);
    await page.mouse.up();
    expect(await page.evaluate(() => window.uiContractServices.navigation)).toEqual([
      '/anfragen/contract-request-due',
    ]);
  });

for (const width of [1280, 1920])
  test(`the server draws the first column as wide as the live list at ${width} px`, async ({ page }) => {
    await openServerList(page, width);
    const heading = page.getByRole('columnheader', { name: 'Anliegen' });
    const columnWidth = () => heading.evaluate((cell) => cell.getBoundingClientRect().width);
    const served = await columnWidth();
    await page.evaluate(() => window.hydrationContract.change());
    await expect(page).toHaveTitle('Anfragen sind bedienbar');
    // Only the wide list has a preview to open.
    const pane = page.getByRole('complementary');
    await expect(page.getByRole('button', { name: /^Vorschau:/ })).toHaveCount(width === 1920 ? 2 : 0);
    await expect(pane).toHaveCount(width === 1920 ? 1 : 0);
    expect(await columnWidth()).toBe(served);
  });

test('phone links keep the caller, category, received time and callback warning together', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-01T11:58:00.000Z'));
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'request-list', { stylesheet: true });
  const link = page.getByRole('link', { name: 'Anfrage öffnen: Heizung fällt aus' });
  await expect(link).toHaveAttribute('href', '/anfragen/contract-request-open');
  await expect(link).toContainText('Ines Imhof (neu) · Wartung');
  await expect(link).toContainText('—·01.10.2026, 10:00·Normal');
  await expect(link).toContainText('Erika Musterfrau·Rückruf überfällig');
  await expect(page.getByRole('table')).toHaveCount(0);
});

// An open request whose promised callback has passed says so in its list row,
// and a callback that passes while the page is open turns the row and the
// detail overdue on the minute tick, without a database event or a reload.
// A closed request never shows it.
test('an overdue callback shows „Rückruf überfällig“ in the list and the detail', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-01T11:58:00.000Z') });
  await openContractFixture(page, 'request-list');
  const overdueRow = page.getByRole('row', { name: /Heizung fällt aus/ });
  const dueRow = page.getByRole('row', { name: /Wartung bestätigen/ });
  const details = page.getByRole('region', { name: 'Anfragedetails', exact: true });
  await expect(overdueRow.getByText('Rückruf überfällig', { exact: true })).toBeVisible();
  await expect(dueRow).toBeVisible();
  await expect(dueRow.getByText('Rückruf überfällig', { exact: true })).toHaveCount(0);
  await expect(details.getByText('Rückruf überfällig', { exact: true })).toHaveCount(0);

  await page.clock.fastForward('03:00');
  await expect(dueRow.getByText('Rückruf überfällig', { exact: true })).toBeVisible();
  await expect(details.getByText('Rückruf überfällig', { exact: true })).toBeVisible();

  await page.getByRole('tab', { name: 'Geschlossen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.listNavigationContract.requests.length)).toBe(1);
  await page.evaluate(() => {
    const [request] = window.listNavigationContract.requests;
    if (!request) throw new Error('expected a recorded list navigation request');
    window.listNavigationContract.commit(request);
  });
  const closedRow = page.getByRole('row', { name: /Rückruf zur Abrechnung/ });
  await expect(closedRow).toBeVisible();
  await expect(closedRow.getByText('Rückruf überfällig', { exact: true })).toHaveCount(0);
});
