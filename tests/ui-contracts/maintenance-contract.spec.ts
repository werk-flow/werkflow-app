import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import type { OrgRole } from '@/lib/roles';
import { switchScheme } from '@/lib/testing/scheme';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '@/lib/testing/skeleton-geometry/recorder';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

type World = NonNullable<Window['maintenanceContract']>;
const READY: World = { record: 'ready', plans: 'ready', files: 'ready', example: 'usual' };
const PLANS_FAILED = 'Die Wartungspläne konnten nicht geladen werden';
const FILES_FAILED = 'Die Dokumente dieses Wartungsvertrags konnten nicht geladen werden';
const STALE = 'Diese Angaben konnten nicht aktualisiert werden und sind eventuell nicht mehr aktuell.';
const PLANS_STALE =
  'Die Wartungspläne konnten nicht aktualisiert werden und sind eventuell nicht mehr aktuell.';
const FILES_STALE = 'Die Dokumente konnten nicht aktualisiert werden und sind eventuell nicht mehr aktuell.';

/** Opens the record inside the real app shell. */
async function openContract(
  page: Page,
  world: Partial<World> = {},
  { width = 1280, role = 'buero' }: { width?: number; role?: OrgRole } = {},
) {
  await page.setViewportSize({ width, height: width < 768 ? 812 : 1000 });
  await page.route('http://localhost/logo-text-dark.svg', (route) =>
    route.fulfill({ path: 'public/logo-text-dark.svg', contentType: 'image/svg+xml' }),
  );
  await page.addInitScript(
    ([contract, member]) => {
      window.maintenanceContract = contract;
      window.sidebarFitRole = member;
      if (location.pathname === '/ui-contracts')
        history.replaceState(null, '', '/service/wartung/vertraege/WDV-2026-007');
    },
    [{ ...READY, ...world }, role] as const,
  );
  await openContractFixture(page, 'sidebar-fit', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Wartungsvertrag WDV-2026-007',
  });
  await page.evaluate(() => document.fonts.ready);
  return page.getByRole('main');
}

/** What the next render of the route answers. */
async function answer(page: Page, change: Partial<World>) {
  await page.evaluate((next) => {
    if (window.maintenanceContract) Object.assign(window.maintenanceContract, next);
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, change);
}

const shot = (page: Page, info: TestInfo, name: string) =>
  page.screenshot({ path: info.outputPath(`${name}.png`), animations: 'disabled' });

/** The whole record in one picture: the page column scrolls, so the window grows to its content. */
async function recordShot(page: Page, info: TestInfo, name: string) {
  const size = page.viewportSize();
  if (!size) throw new Error('The page has no window size.');
  const hidden = await page.getByRole('main').evaluate((main) =>
    Math.max(
      0,
      ...[main, ...main.querySelectorAll('*')].map((node) => {
        const scrolls = /auto|scroll/.test(getComputedStyle(node).overflowY);
        return scrolls ? node.scrollHeight - node.clientHeight : 0;
      }),
    ),
  );
  await page.setViewportSize({ width: size.width, height: size.height + hidden });
  await shot(page, info, name);
  await page.setViewportSize(size);
}

const GROUPS = [
  'Wartungspläne',
  'Beschreibung',
  'Interne Notiz',
  'Dokumente & Bilder',
  'Kunde',
  'Einsatzort',
  'Vertrag',
];

/** Where each group of the record starts: the shared recorder measures only the first ones. */
async function groupPlaces(main: Locator) {
  const places = [];
  for (const name of GROUPS) {
    // By its text: a loading heading has no name yet, and the files' heading counts them.
    const heading = main.locator('h2, h3').filter({ hasText: new RegExp(`^${name}`) });
    places.push(
      await heading.evaluate((node, group) => {
        const { x, y } = node.getBoundingClientRect();
        return { name: group, x, y };
      }, name),
    );
  }
  return places;
}

for (const width of [320, 375, 768, 1280, 1920])
  test(`the record keeps its places when it, its plans and its files arrive at ${width} px`, async ({
    page,
  }) => {
    const main = await openContract(page, { files: 'loading' }, { width });
    const files = main.getByRole('status', { name: 'Dokumente werden geladen' });
    await expect(files).toBeAttached();
    await startSkeletonGeometry(page);
    const waiting = await readSkeletonGeometry(page);
    // Nobody has counted the files yet.
    await expect(files.getByText(/Dokumente & Bilder/)).toHaveText('Dokumente & Bilder');
    await answer(page, { files: 'ready' });
    await expect(files).toHaveCount(0);
    const ready = await readSkeletonGeometry(page);
    const places = await groupPlaces(main);
    await answer(page, { record: 'loading' });
    await expect(main.getByRole('status', { name: 'Wartungsvertrag wird geladen' })).toBeAttached();
    const loading = await readSkeletonGeometry(page);
    const placesLoading = await groupPlaces(main);
    await stopSkeletonGeometry(page);
    for (const [index, { name, y }] of places.entries())
      expect(Math.abs((placesLoading[index]?.y ?? 0) - y), `${name} moves`).toBeLessThanOrEqual(8);
    for (const frame of [loading, waiting])
      expect(
        frameBreaches(frame, ready).map((key) => ({ key, was: frame.parts[key], is: ready.parts[key] })),
      ).toEqual([]);
  });

// The loading page cannot know that a contract covers every site. Such a contract has no call and no directions,
// and no address and contact either: only these missing parts may move what stands below them.
for (const width of [375, 768, 1280, 1920])
  test(`a contract for every site moves only by the parts it lacks at ${width} px`, async ({ page }) => {
    const main = await openContract(page, { example: 'every-site', onePlan: true }, { width });
    await expect(main.getByText('Noch keine Dokumente vorhanden.')).toBeVisible();
    const siteHeight = () =>
      main
        .getByRole('heading', { name: 'Einsatzort', exact: true })
        .evaluate((heading) => heading.closest('section')?.getBoundingClientRect().height ?? 0);
    const ready = await groupPlaces(main);
    const siteReady = await siteHeight();
    await answer(page, { record: 'loading' });
    await expect(main.getByRole('status', { name: 'Wartungsvertrag wird geladen' })).toBeAttached();
    const loading = await groupPlaces(main);
    const siteLines = (await siteHeight()) - siteReady;
    const actionRow = await main.locator('[data-pattern-region="quick"]').evaluate((row) => {
      const { height } = row.getBoundingClientRect();
      return height && height + parseFloat(getComputedStyle(row).marginTop);
    });
    expect(actionRow > 0, 'only a phone has the row').toBe(width < 768);
    const site = loading.find(({ name }) => name === 'Einsatzort');
    for (const [index, { name, x, y }] of loading.entries()) {
      // A column of its own stays: only a group below the site in the same column loses the site's lines.
      const belowSite = site !== undefined && x === site.x && y > site.y;
      const missing = actionRow + (belowSite ? siteLines : 0);
      expect(Math.abs(y - missing - (ready[index]?.y ?? 0)), `${name} moves`).toBeLessThanOrEqual(8);
    }
  });

for (const role of ['admin', 'buero'] as const)
  for (const width of [375, 768, 1280, 1920])
    for (const scheme of ['light', 'dark'] as const)
      test(`@ACCEPT maintenance contract ${role} ${width} ${scheme}`, async ({ page }, info) => {
        await switchScheme(page, scheme);
        const main = await openContract(page, {}, { width, role });
        const name = (state: string) => `${role}-${width}-${state}-${scheme}`;
        await expect(main.getByText('Noch keine Dokumente vorhanden.')).toBeVisible();
        await recordShot(page, info, name('filled'));
        await answer(page, { record: 'loading' });
        await expect(main.getByRole('status', { name: 'Wartungsvertrag wird geladen' })).toBeAttached();
        await recordShot(page, info, name('loading'));
        await answer(page, { record: 'ready', example: 'long' });
        await expect(main.getByText('Wartungsvertrag unterschrieben.pdf')).toBeVisible();
        await recordShot(page, info, name('long'));
        await answer(page, { record: 'failed', plans: 'failed' });
        await expect(main.getByText(STALE)).toHaveCount(1);
        await expect(main.getByText(PLANS_STALE)).toBeVisible();
        await recordShot(page, info, name('stale'));
        await answer(page, { record: 'loading' });
        await answer(page, { record: 'failed' });
        await expect(main.getByRole('alert')).toContainText(
          'Der Wartungsvertrag konnte nicht geladen werden',
        );
        await shot(page, info, name('failed'));
        await answer(page, { record: 'loading' });
        await answer(page, { record: 'ready', example: 'every-site', files: 'failed' });
        await expect(main.getByText(PLANS_FAILED)).toBeVisible();
        await expect(main.getByText(FILES_FAILED)).toBeVisible();
        await recordShot(page, info, name('parts-failed'));
        await answer(page, { plans: 'ready' });
        await expect(main.getByText('Noch keine Wartungspläne zugeordnet')).toBeVisible();
        await recordShot(page, info, name('empty'));
      });

test('the record names its contract, its site and each plan, and leads on from them', async ({ page }) => {
  const main = await openContract(page, { example: 'long' });
  const region = (name: string) => main.getByRole('region', { name, exact: true });
  await expect(page.getByRole('link', { name: 'Wartung', exact: true })).toHaveAttribute(
    'href',
    '/service/wartung',
  );
  await expect(region('Kunde').getByRole('link')).toHaveAttribute('href', '/kunden/client');
  await expect(region('Einsatzort').getByRole('link', { name: '030 5550100' })).toHaveAttribute(
    'href',
    'tel:0305550100',
  );
  await expect(region('Einsatzort').getByRole('link', { name: /Musterstadt/ })).toHaveAttribute(
    'href',
    /^geo:|maps/,
  );
  // The heading counts every plan of the contract, not the three on this page.
  await expect(region('Wartungspläne')).toContainText('53');
  await expect(region('Einsatzort Verwaltungsgebäude').getByRole('link')).toContainText('Archiviert');
  const overdue = main.getByRole('link', { name: /WP-2026-1/ });
  await expect(overdue).toContainText('Überfällig');
  await expect(overdue).toContainText(
    'ANL-2026-001 · Gasbrennwertkessel, ANL-2026-002 · Kaskade aus drei Brennwertgeräten im Dachgeschoss',
  );
  await expect(overdue).toHaveAttribute('href', '/service/wartung?q=WP-2026-1');
  await main.getByRole('button', { name: 'Weiter' }).click();
  expect(await page.evaluate(() => window.listNavigationContract.requests)).toEqual([
    '/service/wartung/vertraege/WDV-2026-007?page=2',
  ]);
});

test('a contract for every site offers neither a call nor directions', async ({ page }) => {
  const main = await openContract(page, { example: 'every-site' }, { width: 375 });
  await expect(main.getByRole('region', { name: 'Einsatzort', exact: true })).toContainText(
    'Alle Einsatzorte',
  );
  await expect(main.locator('[data-pattern-region="quick"]')).toHaveCount(0);
  await expect(main.locator('a[href^="tel:"], a[href^="geo:"], a[href*="maps"]')).toHaveCount(0);
});

test('a failed refresh keeps the contract without its links, and the retry brings them back', async ({
  page,
}) => {
  const main = await openContract(page, {}, { width: 375 });
  const call = main.locator('a[href^="tel:"]');
  await expect(call).toHaveCount(2);
  await answer(page, { record: 'failed' });
  await expect(main.getByText(STALE)).toBeVisible();
  await expect(main.getByText('030 5550100')).toBeVisible();
  await expect(call).toHaveCount(0);
  await expect(main.getByRole('link', { name: /WP-2026-1/ })).toBeEnabled();
  await page.evaluate(() => {
    if (window.maintenanceContract) window.maintenanceContract.record = 'ready';
  });
  await main.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(main.getByText(STALE)).toHaveCount(0);
  await expect(call).toHaveCount(2);
});

test('a renamed file shows its new name with the save, before any live event', async ({ page }) => {
  const main = await openContract(page, { example: 'long' });
  await page.evaluate(() => {
    window.uiContractRenamed = [];
  });
  await main.getByRole('button', { name: 'Dateiaktionen öffnen' }).click();
  await page.getByRole('menuitem', { name: 'Umbenennen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Dateiname' }).fill('Vertrag 2027.pdf');
  await dialog.getByRole('button', { name: 'Umbenennen' }).click();
  await expect(dialog).toHaveCount(0);
  // The action's response renders the route. No event follows.
  expect(await page.evaluate(() => window.uiContractRenamed)).toEqual(['Vertrag 2027.pdf']);
  // The files show the save even when the same render cannot read the contract.
  await answer(page, { record: 'failed', fileName: 'Vertrag 2027.pdf' });
  await expect(main.getByText('Vertrag 2027.pdf')).toBeVisible();
  await expect(main.getByRole('button', { name: 'Dateiaktionen öffnen' })).toBeEnabled();
});

test('a contact that cannot be read hides neither the contract nor its plans and files', async ({ page }) => {
  const main = await openContract(page, { contact: 'failed', example: 'long' }, { width: 375 });
  const site = main.getByRole('region', { name: 'Einsatzort', exact: true });
  await expect(site.getByText('Einsatzort konnte nicht geladen werden')).toBeVisible();
  await expect(main.getByRole('link', { name: /WP-2026-1/ })).toBeVisible();
  await expect(main.getByText('Wartungsvertrag unterschrieben.pdf')).toBeVisible();
  await page.evaluate(() => {
    if (window.maintenanceContract) window.maintenanceContract.contact = 'ready';
  });
  await site.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(site.getByRole('link', { name: '030 5550100' })).toBeVisible();
  // A later failure keeps the last address, without a way to act on it.
  await answer(page, { contact: 'failed' });
  await expect(site.getByText(STALE)).toBeVisible();
  await expect(site.getByText('030 5550100')).toBeVisible();
  await expect(main.locator('a[href^="tel:"]')).toHaveCount(0);
  await expect(main.getByText(STALE)).toHaveCount(1);
});

test('the files load, fail and refresh without the record', async ({ page }) => {
  const main = await openContract(page, { files: 'failed', example: 'long' });
  await expect(main.getByText(FILES_FAILED)).toBeVisible();
  await expect(main.getByRole('link', { name: /WP-2026-1/ })).toBeVisible();
  await page.evaluate(() => {
    if (window.maintenanceContract) window.maintenanceContract.files = 'ready';
  });
  await main.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(main.getByText('Wartungsvertrag unterschrieben.pdf')).toBeVisible();
  await expect(main.getByRole('button', { name: 'Hochladen' })).toBeVisible();
  await page.evaluate(() => {
    if (window.maintenanceContract) window.maintenanceContract.files = 'failed';
    window.calendarContract.emit('document_links');
  });
  // The last known files stay, and nobody changes them until they are current again.
  await expect(main.getByText(FILES_STALE)).toBeVisible();
  await expect(main.getByText('Wartungsvertrag unterschrieben.pdf')).toBeVisible();
  await expect(main.getByRole('button', { name: 'Hochladen' })).toHaveCount(0);
});

test('another contract under the same number never keeps the files and plans of the first', async ({
  page,
}) => {
  const main = await openContract(page, { example: 'long' });
  await expect(main.getByText('Wartungsvertrag unterschrieben.pdf')).toBeVisible();
  await answer(page, {
    contractId: '8e100000-0000-4000-8000-000000000002',
    example: 'usual',
    plans: 'failed',
    files: 'failed',
  });
  await expect(main.getByText(FILES_FAILED)).toBeVisible();
  await expect(main.getByText(PLANS_FAILED)).toBeVisible();
  await expect(main.getByText('Wartungsvertrag unterschrieben.pdf')).toHaveCount(0);
  await expect(main.getByRole('link', { name: /WP-2026-1/ })).toHaveCount(0);
});
