import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { openContractFixture } from './open-fixture';

/** Longer than a phone is wide. */
const FILE_NAME = 'Rechnung 17 für die neue Steigleitung in Haus 3, Strang 5 bis 9.pdf';

test.describe('employee document viewer on touch', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  test(`at 844 px a tap near the download edge reaches Herunterladen for ${FILE_NAME}`, async ({ page }) => {
    await page.addInitScript((file) => {
      window.uiContractFiles = [file];
    }, FILE_NAME);
    await page.route('http://localhost/contract.pdf', (route) => route.fulfill({ body: '' }));
    await openContractFixture(page, 'document-viewer', { stylesheet: true });
    await page.getByRole('main').evaluate((main) => main.setAttribute('data-field-worker', ''));
    await page.getByRole('button', { name: 'Dokument öffnen' }).tap();
    const dialog = page.getByRole('dialog', { name: FILE_NAME });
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

test('the keyboard reaches the end of the longest allowed name on a small phone, the download in view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const name = `${'W'.repeat(496)}.pdf`;
  await page.addInitScript((file) => {
    window.uiContractFiles = [file];
  }, name);
  await page.route('http://localhost/contract.pdf', (route) => route.fulfill({ body: '' }));
  await openContractFixture(page, 'document-viewer', { stylesheet: true });
  await page.getByRole('button', { name: 'Dokument öffnen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('iframe')).toBeAttached();
  await expect(dialog.getByRole('heading')).toHaveText(name);
  const download = dialog.getByRole('button', { name: 'Herunterladen' });
  await expect(download).toBeInViewport({ ratio: 1 });
  /** Whether the last letter of the name can be seen: nothing cuts it off or covers it. */
  const showsEnd = () =>
    dialog.getByRole('heading').evaluate((heading) => {
      const end = document.createRange();
      end.selectNodeContents(heading);
      const line = [...end.getClientRects()].at(-1);
      if (!line) throw new Error('The name has no line.');
      const shown = document.elementFromPoint(line.right - 2, line.top + line.height / 2);
      return shown !== null && heading.contains(shown);
    });
  expect(await showsEnd()).toBe(false);
  // The keys that scroll the name work from the action beside it.
  await download.focus();
  await page.keyboard.press('End');
  await expect.poll(showsEnd).toBe(true);
  await expect(download).toBeFocused();
  await expect(download).toBeInViewport({ ratio: 1 });
});
