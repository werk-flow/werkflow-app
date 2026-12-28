import { expect, test } from '@playwright/test';
import { frameBreaches } from '../../lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '../../lib/testing/skeleton-geometry/recorder';
import { showAppFonts } from '../audit/support/app-fonts';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`history stays last when the work list grows at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      window.uiContractDriftLayout = { page: 'record', example: 'grouped-history' };
    });
    await openContractFixture(page, 'drift-layouts', {
      stylesheet: true,
      heading: 'Heizkörper im Dachgeschoss bleiben kalt',
      extraCss: appFonts(),
    });
    await showAppFonts(page);
    const main = page.getByRole('main');
    const sections = main.locator('[id][tabindex="-1"]');
    const order = () =>
      sections.evaluateAll((nodes) => {
        const history = nodes.find((node) => node.id === 'verlauf')?.getBoundingClientRect();
        if (!history) throw new Error('Missing history');
        return nodes
          .filter((node) => {
            const box = node.getBoundingClientRect();
            return (
              node.id !== 'verlauf' &&
              box.width &&
              Math.abs(box.left - history.left) < 1 &&
              box.bottom > history.top
            );
          })
          .map((node) => node.id);
      });
    await expect(main.getByRole('region', { name: 'Verlauf', exact: true })).toBeVisible();
    expect(await order()).toEqual([]);
    await startSkeletonGeometry(page);
    const before = await readSkeletonGeometry(page);
    const visits = main.getByRole('region', { name: 'Termin', exact: true });
    const heights = await visits.evaluate((section) => {
      const initial = section.clientHeight;
      const row = section.querySelector('[data-slot="list-row"]')?.parentElement;
      if (!row) throw new Error('Missing visit');
      row.after(row.cloneNode(true));
      return { initial, expanded: section.clientHeight };
    });
    expect(heights.expanded).toBeGreaterThan(heights.initial);
    const after = await readSkeletonGeometry(page);
    await stopSkeletonGeometry(page);
    expect(frameBreaches(before, after)).toEqual([]);
    expect(await order()).toEqual([]);
  });
}
