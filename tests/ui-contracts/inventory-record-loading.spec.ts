import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture, nextStepPanel } from './open-fixture';
import { frameBreaches } from '../../lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '../../lib/testing/skeleton-geometry/recorder';

for (const record of ['Bestellung', 'Zählung', 'Warenkorb'])
  for (const width of [320, 375, 768, 1280, 1920])
    test(`${record} keeps its next step and record frame in place at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openContractFixture(page, 'inventory-record-loading', { stylesheet: true, extraCss: appFonts() });
      if (record !== 'Bestellung') await page.getByRole('button', { name: record, exact: true }).click();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const next = nextStepPanel(page);
      await startSkeletonGeometry(page);
      const loading = await readSkeletonGeometry(page);
      const before = await next.boundingBox();
      await page.getByRole('button', { name: 'Anzeigen', exact: true }).click();
      await expect(
        next.getByRole('heading', {
          name:
            record === 'Warenkorb'
              ? 'Nächster Schritt: Positionen prüfen'
              : record === 'Bestellung'
                ? 'Nächster Schritt: Ware annehmen'
                : 'Nächster Schritt: Mengen zählen',
          exact: true,
        }),
      ).toBeVisible();
      const ready = await readSkeletonGeometry(page);
      await stopSkeletonGeometry(page);
      const after = await next.boundingBox();
      if (!before || !after) throw new Error('The next step must stand on both frames.');
      expect(Object.keys(loading.skeletons).length).toBeGreaterThan(0);
      expect(
        frameBreaches(
          { ...loading, parts: { ...loading.parts, next: before } },
          { ...ready, parts: { ...ready.parts, next: after } },
        ),
      ).toEqual([]);
    });
