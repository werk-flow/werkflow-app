import { expect, test, type Page } from '@playwright/test';
import { expectDefined } from '@/lib/testing/spec-support/expect-defined';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { openContractFixture } from './open-fixture';
import { appFonts } from './app-fonts';
import { showAppFonts } from '../audit/support/app-fonts';
import { switchScheme } from '../../lib/testing/scheme';

async function open(page: Page, width: number, read: string) {
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'automation-case', { stylesheet: true, extraCss: appFonts() });
  await refreshCase(page, read);
}

async function refreshCase(page: Page, read: string) {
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

async function preparePdf(page: Page) {
  let calls = 0;
  const replacement = Promise.withResolvers<void>();
  await page.route('**/api/automationen/12790000-0000-4000-8000-000000000001/pdf', async (route) => {
    calls++;
    if (calls === 2) await replacement.promise;
    await route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.6' });
  });
  const link = page.getByRole('link', { name: 'PDF öffnen', exact: true });
  const download = page.getByRole('link', { name: 'Herunterladen', exact: true });
  await page.getByRole('button', { name: 'Als PDF', exact: true }).click();
  await expect(link).toHaveAttribute('href', /^blob:/);
  const first = expectDefined(await link.getAttribute('href'), 'the prepared PDF URL');
  expect(await download.getAttribute('href')).toBe(first);
  return {
    async expectKept() {
      expect(await link.getAttribute('href')).toBe(first);
      expect(await download.getAttribute('href')).toBe(first);
      expect(calls).toBe(1);
    },
    async expectReplaced() {
      await expect.poll(() => calls).toBe(2);
      await expect(link).toHaveCount(0);
      await expect(download).toHaveCount(0);
      replacement.resolve();
      await expect(link).toHaveAttribute('href', /^blob:/);
      const latest = expectDefined(await link.getAttribute('href'), 'the replacement PDF URL');
      expect(latest).not.toBe(first);
      await expect(download).toHaveAttribute('href', latest);
      expect(calls).toBe(2);
    },
  };
}

test('closing the request keeps the prepared PDF and a corrected phone refreshes both links', async ({
  page,
}) => {
  await open(page, 1280, 'sent');
  const pdf = await preparePdf(page);

  await refreshCase(page, 'closed');
  await expect(visibleText(page, 'Geschlossen')).toBeVisible();
  await pdf.expectKept();

  await refreshCase(page, 'corrected-phone');
  await expect(visibleText(page, '0170 5550110')).toBeVisible();
  await pdf.expectReplaced();
});

test('a late photo check without a reading refreshes both PDF links', async ({ page }) => {
  await open(page, 1280, 'plate-unchecked');
  await expect(visibleText(page, 'Nicht geprüft')).toBeVisible();
  const pdf = await preparePdf(page);

  await refreshCase(page, 'plate-blurry');
  await expect(visibleText(page, 'Unscharf')).toBeVisible();
  await pdf.expectReplaced();
});

test('a renewed photo URL keeps the prepared PDF and a new reading refreshes both links', async ({
  page,
}) => {
  await open(page, 1280, 'plate-expired');
  await expect(visibleText(page, 'Das Foto konnte nicht geladen werden.')).toBeVisible();
  const pdf = await preparePdf(page);

  await refreshCase(page, 'plate-renewed');
  await expect(page.getByRole('img', { name: 'Typenschild' })).toBeVisible();
  await pdf.expectKept();

  await refreshCase(page, 'plate-year');
  await expect(visibleText(page, '2019')).toBeVisible();
  await pdf.expectReplaced();
});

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
      calls++;
      if (calls === 1) await response.promise;
      if (calls === 2) await route.fulfill({ status: 500 });
      else await route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.6' });
    });

    const action = page.getByRole(width === 375 ? 'menuitem' : 'button', { name: 'Als PDF', exact: true });
    const start = async (first: boolean) => {
      if (width === 375) {
        const menu = page.getByRole('button', { name: 'Weitere Aktionen' });
        await expect(menu).toBeInViewport({ ratio: 1 });
        await menu.click();
        await expect(page.getByRole('menuitem', { name: 'Löschen' })).toBeInViewport({ ratio: 1 });
      }
      await expect(action).toBeVisible();
      await expect(action).toBeInViewport({ ratio: 1 });
      if (first) await capture(page, width, 'rest');
      await action.press('Enter');
    };
    const convertTop = () =>
      page
        .getByRole('button', { name: 'Umwandeln', exact: true })
        .evaluate((node) => node.getBoundingClientRect().top);
    const link = page.getByRole('link', { name: 'PDF öffnen', exact: true });
    await start(true);
    await expect(visibleText(page, 'PDF wird erstellt…', true)).toBeVisible();
    await capture(page, width, 'working');
    const workingTop = await convertTop();
    response.resolve();
    await expect(link).toBeVisible();
    expect(await convertTop()).toBe(workingTop);
    await capture(page, width, 'ready');
    await start(false);
    await expect(page.getByRole('alert')).toContainText('PDF konnte nicht erstellt werden');
    await capture(page, width, 'failed');
    await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
    await expect(link).toHaveAttribute('href', /^blob:/);
    const download = page.getByRole('link', { name: 'Herunterladen', exact: true });
    await expect(download).toHaveAttribute('download', 'ANF-2026-0007.pdf');
    expect(await download.getAttribute('href')).toEqual(await link.getAttribute('href'));
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(calls).toBe(3);
  });
}
