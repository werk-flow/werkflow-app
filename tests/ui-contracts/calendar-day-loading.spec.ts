import { expect, test } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '@/lib/testing/skeleton-geometry/recorder';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

const days = [
  ['2026-12-18', 'Freitag'],
  ['2026-12-19', 'Kein Arbeitstag'],
  ['2026-12-25', '1. Weihnachtstag'],
] as const;

for (const [date, label] of days) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`employee day keeps its loading geometry on ${date} in ${scheme}`, async ({ page }) => {
      await page.clock.setFixedTime(new Date(`${date}T09:00:00Z`));
      await page.setViewportSize({ width: 375, height: 812 });
      await switchScheme(page, scheme);
      await openContractFixture(page, 'calendar-day-loading', {
        stylesheet: true,
        extraCss: appFonts(),
        heading: 'Tagesansicht',
      });
      await expect(page.getByRole('status', { name: 'Kalender wird geladen' })).toBeVisible();
      await startSkeletonGeometry(page);
      const loading = await readSkeletonGeometry(page);
      await page.getByRole('button', { name: 'Einträge zeigen' }).click();
      const day = page.getByRole('main').locator(`[data-day-view="${date}"]`);
      await expect(day.getByText('Keine Einträge für diesen Tag.')).toBeVisible();
      const ready = await readSkeletonGeometry(page);
      await stopSkeletonGeometry(page);
      expect(frameBreaches(loading, ready)).toEqual([]);
      expect(loading.skeletons['content:0']?.[0]?.height).toBe(20);
      expect(loading.parts['content:0']?.height).toBe(ready.parts['content:0']?.height);
      await expect(day.getByText(label, { exact: true })).toBeVisible();
    });
  }
}
