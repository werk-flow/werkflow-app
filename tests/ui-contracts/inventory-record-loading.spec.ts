import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture, nextStepPanel } from './open-fixture';
import { frameBreaches } from '../../lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '../../lib/testing/skeleton-geometry/recorder';

/** What each basket says about the order, under its title. */
const BASKET_STATES: Partial<Record<string, readonly [pill: string, note: string]>> = {
  Warenkorb: ['Im Shop bestellt', 'Der Shop hat die Bestellung schon'],
  'Nicht bestellt': ['Nur Warenkorb', 'Noch nicht bestellt'],
  'Ohne Rückmeldung': ['Bestellung unklar', 'Shop hat nicht gesagt, ob bestellt wurde'],
};

for (const record of ['Bestellung', 'Zählung', ...Object.keys(BASKET_STATES)])
  for (const width of [320, 375, 768, 1280, 1920])
    test(`${record} keeps its next step and record frame in place at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openContractFixture(page, 'inventory-record-loading', { stylesheet: true, extraCss: appFonts() });
      if (record !== 'Bestellung') await page.getByRole('button', { name: record, exact: true }).click();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const next = nextStepPanel(page);
      const basketState = BASKET_STATES[record];
      await startSkeletonGeometry(page);
      const loading = await readSkeletonGeometry(page);
      const before = await next.boundingBox();
      await page.getByRole('button', { name: 'Anzeigen', exact: true }).click();
      await expect(
        next.getByRole('heading', {
          name: basketState
            ? 'Nächster Schritt: Positionen prüfen'
            : record === 'Bestellung'
              ? 'Nächster Schritt: Ware annehmen'
              : 'Nächster Schritt: Mengen zählen',
          exact: true,
        }),
      ).toBeVisible();
      for (const words of basketState ?? [])
        await expect(page.getByRole('main').getByText(words, { exact: true })).toBeVisible();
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

/** After the takeover the order page is the only place left that says whether the shop ordered. */
for (const [record, words, never] of [
  ['Offene Bestellung', ['Bestellung nicht bestätigt', 'Frag beim Großhändler nach'], 'Noch nicht bestellt'],
  ['Verworfen', ['Was du im Shop bestellt hast, bleibt dort bestellt.'], 'ohne Bestellung'],
] as const)
  test(`${record} never claims that the shop did not order`, async ({ page }) => {
    await openContractFixture(page, 'inventory-record-loading', { stylesheet: true });
    await page.getByRole('button', { name: record, exact: true }).click();
    await page.getByRole('button', { name: 'Anzeigen', exact: true }).click();
    const main = page.getByRole('main');
    for (const text of words) await expect(main.getByText(text)).toBeVisible();
    await expect(main.getByText(never)).toHaveCount(0);
  });
