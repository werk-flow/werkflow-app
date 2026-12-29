import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test('office material loads as four paired rows without a count or commands', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractJobRecord = 'loading';
  });
  await openContractFixture(page, 'edit-job', { stylesheet: true });
  const material = page.getByRole('region', { name: 'Material', exact: true });
  await expect(material.getByRole('heading', { name: 'Material', exact: true })).toBeVisible();
  await expect(material).toHaveText('Material');
  await expect(material.getByRole('button')).toHaveCount(0);
  for (const width of [320, 375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const rows = await material.evaluate((section) =>
      Array.from(section.querySelectorAll('[data-slot="list-row"]'), (row) => {
        const bars = Array.from(row.querySelectorAll('[data-slot="skeleton"]'), (bar) =>
          bar.getBoundingClientRect(),
        );
        const [title, detail] = bars;
        return {
          height: row.getBoundingClientRect().height,
          gap: title && detail && detail.top - title.bottom,
          bars: bars.map((bar) => [bar.height, Math.round((100 * bar.width) / row.clientWidth)]),
        };
      }),
    );
    expect(rows, `material at ${width}px`).toEqual(
      [
        [64, 40],
        [48, 52],
        [72, 34],
        [56, 46],
      ].map(([title, detail]) => ({
        height: 52,
        gap: 6,
        bars: [
          [14, title],
          [12, detail],
        ],
      })),
    );
  }
});
