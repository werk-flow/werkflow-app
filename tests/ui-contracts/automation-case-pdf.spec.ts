import { expect, test, type Page } from '@playwright/test';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { openContractFixture } from './open-fixture';
import { appFonts } from './app-fonts';
import { showAppFonts } from '../audit/support/app-fonts';
import { switchScheme } from '../../lib/testing/scheme';

async function open(page: Page, width: number, read: string) {
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'automation-case', { stylesheet: true, extraCss: appFonts() });
  await page.evaluate(
    (detail) => window.dispatchEvent(new CustomEvent('contract-case-read', { detail })),
    read,
  );
}

async function capture(page: Page, width: number, state: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await switchScheme(page, scheme);
    await showAppFonts(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({
      path: test.info().outputPath(`${state}-${width}-${scheme}.png`),
      animations: 'disabled',
    });
  }
}

for (const width of [375, 1280]) {
  test(`an unsent case has no PDF action at ${width}px`, async ({ page }) => {
    await open(page, width, 'open');
    await page.getByRole('button', { name: 'Weitere Aktionen' }).click();
    await expect(page.getByRole('menuitem', { name: 'Löschen' })).toBeVisible();
    await expect(textInDom(page, 'Als PDF')).toHaveCount(0);
  });
  test(`the office can retry a failed PDF and open or save the same bytes at ${width}px`, async ({
    page,
  }) => {
    await open(page, width, 'checked');
    const response = Promise.withResolvers<void>();
    let calls = 0;
    await page.route('**/api/automationen/12790000-0000-4000-8000-000000000001/pdf', async (route) => {
      if (++calls === 1) {
        await response.promise;
        await route.fulfill({ status: 500 });
      } else await route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.6' });
    });
    if (width === 375) await page.getByRole('button', { name: 'Weitere Aktionen' }).click();
    const action = page.getByRole(width === 375 ? 'menuitem' : 'button', { name: 'Als PDF', exact: true });
    await expect(action).toBeVisible();
    await capture(page, width, 'rest');
    await action.press('Enter');
    await expect(visibleText(page, 'PDF wird erstellt…', true)).toBeVisible();
    await capture(page, width, 'working');
    response.resolve();
    await expect(page.getByRole('alert')).toContainText('PDF konnte nicht erstellt werden');
    await capture(page, width, 'failed');
    await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
    const link = page.getByRole('link', { name: 'PDF öffnen', exact: true });
    await expect(link).toHaveAttribute('href', /^blob:/);
    const download = page.getByRole('link', { name: 'Herunterladen', exact: true });
    await expect(download).toHaveAttribute('download', 'ANF-2026-0007.pdf');
    expect(await download.getAttribute('href')).toEqual(await link.getAttribute('href'));
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(calls).toBe(2);
    await capture(page, width, 'ready');
  });
}
