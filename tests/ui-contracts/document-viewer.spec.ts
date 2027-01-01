import { expectNoAxeViolations } from '../audit/support/axe';
import { expect, test, type Locator } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { openContractFixture } from './open-fixture';
import { switchScheme } from '../../lib/testing/scheme';

/** Longer than a phone is wide. */
const FILE_NAME = 'Rechnung 17 für die neue Steigleitung in Haus 3, Strang 5 bis 9.pdf';

test.describe('employee document viewer on touch', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  for (const name of [FILE_NAME, 'Rechnung.pdf']) {
    test(`at 844 px a tap near the download edge reaches Herunterladen for ${name}`, async ({ page }) => {
      await page.addInitScript((file) => {
        window.uiContractFiles = [file];
      }, name);
      await page.route('http://localhost/contract.pdf', (route) => route.fulfill({ body: '' }));
      await openContractFixture(page, 'document-viewer', { stylesheet: true });
      await page.getByRole('main').evaluate((main) => main.setAttribute('data-field-worker', ''));
      await page.getByRole('button', { name: 'Dokument öffnen' }).tap();
      const dialog = page.getByRole('dialog', { name });
      const download = dialog.getByRole('button', { name: 'Herunterladen' });
      await expect(dialog.locator('iframe')).toBeAttached();
      await download.tap({ trial: true });
      expect(
        await download.evaluate((button) => {
          const { right, top } = button.getBoundingClientRect();
          return button.contains(document.elementFromPoint(right - 8, top + 4));
        }),
        'Herunterladen must receive the tap instead of Schließen',
      ).toBe(true);
    });
  }
});

test('Tab and Shift+Tab stay in the PDF document dialog and skip the embedded viewer', async ({ page }) => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await page.route('http://localhost/contract.pdf', async (route) =>
    route.fulfill({ contentType: 'application/pdf', body: Buffer.from(await pdf.save()) }),
  );
  await openContractFixture(page, 'document-viewer', { stylesheet: true });
  const opener = page.getByRole('button', { name: 'Dokument öffnen' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: FILE_NAME });
  await expect(dialog.locator('iframe')).toBeVisible();
  const expand = dialog.getByRole('button', { name: 'Vollbild' });
  const open = dialog.getByRole('link', { name: 'Neuer Tab' });
  const download = dialog.getByRole('button', { name: 'Herunterladen' });
  const region = dialog.getByRole('region', { name: `Vorschau ${FILE_NAME}` });
  const close = dialog.getByRole('button', { name: 'Schließen', exact: true });
  await expand.focus();
  // Walk two full circuits, including both boundaries of the focus trap.
  for (const control of [open, download, region, close, expand, open, download, region, close, expand]) {
    await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
  }
  for (const control of [close, region, download, open, expand]) {
    await page.keyboard.press('Shift+Tab');
    await expect(control).toBeFocused();
  }
  await expect(dialog.locator('iframe')).toHaveAttribute('title', FILE_NAME);
  await expect(open).toHaveAttribute('href', 'http://localhost/contract.pdf');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('the longest allowed name leaves the preview its half of a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.addInitScript(
    (name) => {
      window.uiContractFiles = [name];
    },
    `${'W'.repeat(496)}.pdf`,
  );
  await page.route('http://localhost/contract.pdf', (route) => route.fulfill({ body: '' }));
  await openContractFixture(page, 'document-viewer', { stylesheet: true });
  await page.getByRole('button', { name: 'Dokument öffnen' }).click();
  const dialog = page.getByRole('dialog');
  const heightOf = (part: Locator) => part.evaluate((element) => element.getBoundingClientRect().height);
  await expect(dialog.locator('iframe')).toBeAttached();
  expect(await heightOf(dialog.getByRole('region', { name: /^Vorschau/ }))).toBeGreaterThan(
    (await heightOf(dialog)) * 0.45,
  );
  const download = dialog.getByRole('button', { name: 'Herunterladen' });
  await expect(download).toBeInViewport({ ratio: 1 });
  // The keys that scroll the name work from the action beside it.
  const title = dialog.getByRole('heading');
  const titleTop = () => title.evaluate((heading) => heading.getBoundingClientRect().top);
  const top = await titleTop();
  await download.focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(titleTop).toBeLessThan(top);
  await expect(download).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath('longest-name.png') });
  await expectNoAxeViolations(page, 'viewer with the longest name', { include: '[role="dialog"]' });
});

for (const width of [375, 1280]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`PDF preview is accessible at ${width}px in ${theme} theme`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await switchScheme(page, theme);
      const pdf = await PDFDocument.create();
      pdf.addPage();
      await page.route('http://localhost/contract.pdf', async (route) =>
        route.fulfill({ contentType: 'application/pdf', body: Buffer.from(await pdf.save()) }),
      );
      await openContractFixture(page, 'document-viewer', { stylesheet: true });
      await page.evaluate(
        (name) => document.documentElement.classList.toggle('dark', name === 'dark'),
        theme,
      );
      await page.getByRole('button', { name: 'Dokument öffnen' }).click();
      const dialog = page.getByRole('dialog', { name: FILE_NAME });
      await expect(dialog.locator('iframe')).toBeVisible();
      // The tile and the row that open the viewer cut a long name, so its title shows all of it.
      const title = dialog.getByRole('heading', { name: FILE_NAME });
      expect(await title.evaluate((heading) => heading.scrollWidth <= heading.clientWidth)).toBe(true);
      await page.screenshot({ path: test.info().outputPath(`pdf-${width}-${theme}.png`) });
      await expectNoAxeViolations(page, 'PDF document viewer', { include: '[role="dialog"]' });
    });
  }
}
