import { expect, test } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

for (const theme of ['light', 'dark'] as const) {
  test(`office project links keep the job number readable beside the sidebar in ${theme}`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.uiContractJobRecord = 'office-project';
    });
    await openContractFixture(page, 'edit-job', { stylesheet: true, extraCss: appFonts() });
    await switchScheme(page, theme);
    await page.evaluate(() => document.fonts.ready);
    const main = page.getByRole('main');
    const link = main.getByRole('link', { name: /AUF-2026-155.*Übergabe offen/ });
    await expect(link).toHaveAttribute('href', '/auftraege/projekt/PRO-2026-007/AUF-2026-155');
    for (const width of [375, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await main.evaluate((element, width) => {
        element.style.marginInlineStart = width >= 768 ? '248px' : '0';
      }, width);
      const { titleWidth, ...layout } = await link.evaluate((row) => {
        const date = row.firstElementChild;
        const title = Array.from(row.querySelectorAll('div')).find((node) =>
          node.firstChild?.nodeValue?.startsWith('AUF-2026-155'),
        );
        const badge = row.querySelector('[data-slot="badge"]');
        if (!date || !title || !badge) throw Error('Missing date, job identity or status');
        const d = date.getBoundingClientRect();
        const t = title.getBoundingClientRect();
        const b = badge.getBoundingClientRect();
        return {
          date: d.width,
          gap: t.left - d.right,
          stacked: b.top >= t.bottom && b.left === t.left,
          inline: b.left >= t.right && b.top < t.bottom,
          titleWidth: t.width,
          overflow: row.scrollWidth - row.clientWidth,
        };
      });
      expect.soft(layout, 'job link at ' + width).toEqual({
        date: width === 375 ? 92 : 110,
        gap: width === 375 ? 10 : 16,
        stacked: width <= 768,
        inline: width > 768,
        overflow: 0,
      });
      expect.soft(titleWidth, 'job identity at ' + width).toBeGreaterThanOrEqual(200);
    }
  });
}
