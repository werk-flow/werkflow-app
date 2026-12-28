import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';
import { frameBreaches } from '../../lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '../../lib/testing/skeleton-geometry/recorder';

const office = { heading: 'Inventar', stylesheet: true, extraCss: appFonts() };

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`the office article list keeps its frame and transfer action at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'inventory-refresh', office);
    const results = page.getByRole('region', { name: 'Alle Artikel', exact: true });
    const transfer = results.getByRole('button', { name: 'Umlagern', exact: true }).first();
    await expect(transfer).toBeVisible();
    await page.evaluate(() => window.uiContractInventoryLoading(true));
    await expect(results).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await startSkeletonGeometry(page);
    const loading = await readSkeletonGeometry(page);
    await page.evaluate(() => window.uiContractInventoryLoading(false));
    await expect(transfer).toBeVisible();
    const ready = await readSkeletonGeometry(page);
    await stopSkeletonGeometry(page);
    expect(Object.keys(loading.skeletons).length).toBeGreaterThan(0);
    expect(frameBreaches(loading, ready)).toEqual([]);
    if (width >= 768) {
      const place = results.getByRole('cell').filter({ hasText: 'Hauptlager' });
      const height = await place.evaluate((element) => element.clientHeight);
      expect(height).toBeLessThan(112);
    }
  });
}

test('numbered places separate their names from stock and align transfers and status on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'inventory-refresh', office);
  const list = page.getByRole('region', { name: 'Alle Artikel', exact: true });
  const valve = list.getByRole('group', { name: /^Rückflussverhinderer/ });
  const name = valve.getByText('Bus 1', { exact: true });
  const stock = valve.getByText(/^4 Stück/);
  await expect(stock).toHaveText('4 Stück · 1 reserviert · 3 verfügbar');
  const top = (element: Element) => element.getBoundingClientRect().top;
  expect(await stock.evaluate(top)).toBeGreaterThan(await name.evaluate(top));
  const buttons = list.getByRole('button', { name: 'Umlagern', exact: true });
  await expect(buttons).toHaveCount(2);
  const left = (element: Element) => element.getBoundingClientRect().left;
  expect(await buttons.first().evaluate(left)).toEqual(await buttons.last().evaluate(left));
  const status = await valve.getByText('Auf Lager', { exact: true }).evaluate(top);
  const title = await valve.getByText(/^Rückflussverhinderer/).evaluate(top);
  expect(Math.abs(status - title)).toBeLessThan(4);
});
