import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

test('a short section count keeps the action on the same row at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 });
  await openContractFixture(page, 'section-count', { stylesheet: true, extraCss: appFonts() });
  await page.evaluate(() => document.fonts.ready);
  const heights = await page
    .getByRole('main')
    .locator('[data-pattern-region="heading"]')
    .evaluateAll((headings) => headings.map((heading) => heading.getBoundingClientRect().height));
  expect(heights).toHaveLength(2);
  expect(heights[0]).toBe(heights[1]);
});
