import { expect, test, type Page } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import {
  startSkeletonGeometry,
  readSkeletonGeometry,
  stopSkeletonGeometry,
} from '@/lib/testing/skeleton-geometry/recorder';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

async function monthView(page: Page, view: Window['monthView']) {
  await page.evaluate((value) => {
    const loading = window.monthView === 'loading';
    window.monthView = value;
    if (loading) return void window.dispatchEvent(new Event('ui-contract:route-refresh'));
    window.dispatchEvent(new CustomEvent('ui-contract:realtime', { detail: 'open_item_signals' }));
  }, view);
}

for (const width of [375, 1280, 1920])
  for (const role of ['admin', 'buero'] as const)
    for (const scheme of ['light', 'dark'] as const) {
      test(`@ACCEPT accounting month ${role} ${width} ${scheme}`, async ({ page }, info) => {
        await switchScheme(page, scheme);
        await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
        await page.route('http://localhost/logo-text-dark.svg', (route) =>
          route.fulfill({ path: 'public/logo-text-dark.svg', contentType: 'image/svg+xml' }),
        );
        await page.addInitScript((value) => {
          window.monthView = 'findings';
          window.sidebarFitRole = value;
          if (location.pathname === '/ui-contracts')
            history.replaceState(null, '', '/rechnungen/buchhaltung/2026-11');
        }, role);
        await openContractFixture(page, 'sidebar-fit', {
          stylesheet: true,
          extraCss: appFonts(),
          heading: 'November 2026',
        });
        await page.evaluate(() => document.fonts.ready);
        const main = page.getByRole('main');
        const capture = (state: string) =>
          page.screenshot({
            path: info.outputPath(`${role}-${width}-${state}-${scheme}.png`),
            animations: 'disabled',
          });
        await expect(main.getByText('3 Punkte zu klären')).toBeVisible();
        await expect(main.getByText('Betrifft RE-2026-0133 und RE-2026-0132.')).toBeVisible();
        await expect(main.getByText('Betrifft RE-2026-0130.')).toBeVisible();
        await expect(main.getByText('Betrifft RE-2026-0131.')).toBeVisible();
        await expect(main.getByRole('link', { name: 'Konto eintragen' })).toHaveAttribute(
          'href',
          '/einstellungen/buchhaltung?konto=4',
        );
        await expect(main.getByRole('button', { name: /Nummern vergeben|Abschließen/ })).toHaveCount(0);
        await capture('findings');
        await startSkeletonGeometry(page);
        const ready = await readSkeletonGeometry(page);
        await monthView(page, 'loading');
        await expect(main.getByText('3 Punkte zu klären')).toHaveCount(0);
        const loading = await readSkeletonGeometry(page);
        await stopSkeletonGeometry(page);
        const differences = frameBreaches(loading, ready).map((key) => ({
          key,
          loading: loading.parts[key],
          ready: ready.parts[key],
        }));
        expect.soft(differences).toEqual([]);
        await capture('loading');
        await monthView(page, 'failed');
        await expect(main.getByRole('alert')).toContainText('Der Monat konnte nicht geladen werden');
        await capture('failed');
        await page.evaluate(() => {
          window.monthView = 'empty';
        });
        await main.getByRole('button', { name: 'Erneut versuchen' }).click();
        await expect(main.getByText('In diesem Monat gibt es nichts zu übergeben.')).toBeVisible();
        await capture('empty');
        await monthView(page, 'unsupported');
        await expect(main.getByText(/Dafür kann WerkFlow/)).toBeVisible();
        await monthView(page, 'ready');
        await expect(main.getByText('Alles geklärt')).toBeVisible();
        await capture('ready');
        const totals = main.getByRole('heading', { name: 'Kontrollsummen' });
        const docs = main.getByRole('heading', { name: 'Belege' });
        if (width === 375)
          expect(await totals.evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(
            await docs.evaluate((el) => el.getBoundingClientRect().top),
          );
        const more = main.getByRole('button', { name: 'Alle 21 Belege anzeigen' });
        await more.press('Enter');
        await expect(main.getByText('8400 an 10025')).toBeVisible();
        await monthView(page, 'failed');
        await expect(main.getByText(/eventuell nicht mehr aktuell/)).toBeVisible();
        await expect(main.getByText('8400 an 10025')).toBeVisible();
        await expect(main.getByText('Summe brutto')).toBeVisible();
        await page.evaluate(() => {
          window.monthView = 'findings';
        });
        await main.getByRole('button', { name: 'Erneut versuchen' }).click();
        await expect(main.getByText('3 Punkte zu klären')).toBeVisible();
      });
    }
