import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

function orderGeometry(main: Element, loading: boolean) {
  // Read the placeholder in the same turn as the first response, before the tab's import resolves.
  if (loading) window.uiContractAnswerInventoryRead('orders-without-baskets');
  const phone = window.innerWidth < 768;
  const row = main.querySelector(phone ? 'ul[aria-label="Bestellungen"] [data-slot=list-row]' : 'tbody tr');
  if (!row || row.hasAttribute('data-skeleton') !== loading) throw new Error('Unexpected order row');
  const placeholder = phone
    ? row.querySelectorAll('[data-slot=skeleton]')[1]
    : row.querySelector('td:nth-child(5) [data-slot=skeleton]');
  const status = loading ? placeholder : row.querySelector('[data-slot=badge]');
  if (!status) throw new Error('Missing order status');
  const box = status.getBoundingClientRect();
  return {
    size: [box.width, box.height],
    top: box.top,
    right: box.right,
    headers: phone ? [] : Array.from(main.querySelectorAll('th'), (head) => head.getBoundingClientRect().x),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  };
}

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`Bestellungen reserves the status pill and keeps its columns in place at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openContractFixture(page, 'inventory-refresh', {
      heading: 'Inventar',
      stylesheet: true,
      extraCss: appFonts(),
    });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const main = page.getByRole('main');
    const loading = await main.evaluate(orderGeometry, true);
    await expect(main.getByRole('link', { name: /GM-20413/ })).toBeVisible();
    const ready = await main.evaluate(orderGeometry, false);
    expect(loading.headers).toHaveLength(width < 768 ? 0 : 6);
    expect(ready.headers).toEqual(loading.headers);
    expect(loading.size).toEqual([84, 22]);
    expect(Math.abs(loading.top - ready.top)).toBeLessThanOrEqual(8);
    expect(ready.right).toBeLessThanOrEqual(width);
    expect([loading.overflow, ready.overflow]).toEqual([0, 0]);
    if (width === 768) {
      const table = main
        .getByRole('region', { name: 'Bestellungen', exact: true })
        .filter({ has: page.getByRole('table') });
      await expect(table).toHaveAttribute('tabindex', '0');
      await table.press('ArrowRight');
      await expect.poll(() => table.evaluate((region) => region.scrollLeft)).toBeGreaterThan(0);
    }
  });
}
