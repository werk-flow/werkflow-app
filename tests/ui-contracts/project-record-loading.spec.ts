import { expect, test, type Page } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

async function progressTop(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  const main = page.getByRole('main');
  await main.evaluate((element, width) => {
    // Leave the same room as the sidebar and the phone header actions.
    element.style.marginInlineStart = width >= 768 ? '248px' : '0';
    element.style.setProperty('--shell-actions', width >= 768 ? '0px' : '80px');
  }, width);
  return main
    .getByText('Fortschritt', { exact: true })
    .evaluate((title) => title.getBoundingClientRect().top);
}

for (const theme of ['light', 'dark'] as const) {
  test(`the project status placeholders keep progress in place beside the sidebar in ${theme}`, async ({
    page,
    context,
  }) => {
    const loading = await context.newPage();
    await Promise.all(
      [page, loading].map(async (view) => {
        await view.addInitScript((pending) => {
          window.uiContractJobRecord = pending ? 'office-project-loading' : 'office-project';
        }, view === loading);
        await openContractFixture(view, 'edit-job', { stylesheet: true, extraCss: appFonts() });
        await switchScheme(view, theme);
        await view.evaluate(() => document.fonts.ready);
      }),
    );
    for (const width of [320, 375, 768, 1280, 1920]) {
      const [held, ready] = await Promise.all([progressTop(loading, width), progressTop(page, width)]);
      expect.soft(Math.abs(held - ready), 'progress shift at ' + width).toBeLessThanOrEqual(8);
    }
  });
}
