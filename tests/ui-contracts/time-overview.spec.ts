import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`the balance and four months keep both headings in place at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const positions = () =>
      page
        .getByRole('main')
        .getByRole('heading', { level: 2 })
        .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
    await openContractFixture(page, 'own-account', { stylesheet: true });
    const loading = await positions();
    await page.evaluate(() => window.dispatchEvent(new Event('ui-contract:route-refresh')));
    await expect(page.getByRole('heading', { name: 'Monatswerte', exact: true })).toBeVisible();
    const ready = await positions();
    expect(loading).toHaveLength(2);
    expect(ready).toHaveLength(2);
    for (const [i, top] of ready.entries())
      expect(
        Math.abs(top - (loading[i] ?? Infinity)),
        JSON.stringify({ loading, ready }),
      ).toBeLessThanOrEqual(8);
    const months = page
      .getByRole('region', { name: 'Monatswerte', exact: true })
      .filter({ has: page.getByRole('heading', { name: 'Monatswerte', exact: true }) });
    await expect(months.getByText('Vorbereitet', { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(months).not.toContainText('+160:00');
    await expect(months).toContainText('+1:00 Std.');
    await expect(page.getByRole('main')).toContainText('−3:10 Std.');
  });
}
