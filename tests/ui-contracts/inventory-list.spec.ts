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
    const transfer = results.getByRole('button', { name: 'Umlagern', exact: true });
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
