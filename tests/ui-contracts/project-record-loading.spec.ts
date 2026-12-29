import { expect, test, type Page } from '@playwright/test';
import { switchScheme } from '@/lib/testing/scheme';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

function jobRows(page: Page) {
  return page.getByRole('main').locator('[data-pattern-region="main"] [data-slot="list-row"]');
}

async function workPositions(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  const main = page.getByRole('main');
  await main.evaluate((element, width) => {
    // Leave the same room as the sidebar and the phone header actions.
    element.style.marginInlineStart = width >= 768 ? '248px' : '0';
    element.style.setProperty('--shell-actions', width >= 768 ? '0px' : '80px');
  }, width);
  const progress = await main
    .getByText('Fortschritt', { exact: true })
    .evaluate((title) => title.getBoundingClientRect().top);
  const jobs = await jobRows(page).evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().top));
  return { progress, jobs };
}

async function loadingRows(page: Page) {
  return jobRows(page).evaluateAll((rows) =>
    rows.map((row) => {
      const bars = Array.from(row.querySelectorAll('[data-slot="skeleton"]'), (bar) =>
        bar.getBoundingClientRect(),
      );
      const [title, detail, pill] = bars;
      if (!title || !detail || !pill || bars.length !== 3) return { bars: bars.length };
      const column = row.getBoundingClientRect().width - 84 - 12;
      return {
        heights: [title.height, detail.height],
        widths: [title, detail].map((bar) => Math.round((100 * bar.width) / column)),
        gap: detail.top - title.bottom,
        pill: [pill.width, pill.height, pill.left - title.left - column],
      };
    }),
  );
}

for (const theme of ['light', 'dark'] as const) {
  test(`the project placeholders keep progress and child jobs in place in ${theme}`, async ({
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
      const [held, ready] = await Promise.all([workPositions(loading, width), workPositions(page, width)]);
      expect
        .soft(Math.abs(held.progress - ready.progress), 'progress shift at ' + width)
        .toBeLessThanOrEqual(8);
      const title = loading.getByRole('main').locator('.record-summary h1');
      await expect(title.locator('[data-slot="skeleton"]')).toBeVisible();
      await expect(title).toHaveCSS('height', width < 768 ? '56px' : '32px');
      await expect(loading.getByRole('link', { name: 'Aufträge', exact: true })).toHaveAttribute(
        'href',
        '/auftraege',
      );
      const row = { heights: [14, 12], gap: 6, pill: [84, 22, 12] };
      expect.soft(await loadingRows(loading), 'project job placeholders at ' + width).toEqual([
        { ...row, widths: [64, 40] },
        { ...row, widths: [48, 52] },
        { ...row, widths: [72, 34] },
      ]);
      expect(ready.jobs).toHaveLength(3);
      for (const [index, top] of ready.jobs.entries()) {
        const shift = Math.abs(top - (held.jobs[index] ?? NaN));
        expect.soft(shift, 'job ' + index + ' shift at ' + width).toBeLessThanOrEqual(8);
      }
    }
  });
}
