import { expectNoAxeViolations } from '../audit/support/axe';
import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { openContractFixture } from './open-fixture';
import { switchScheme } from '../../lib/testing/scheme';

test('Tab and Shift+Tab stay in the PDF document dialog and skip the embedded viewer', async ({ page }) => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await page.route('http://localhost/contract.pdf', async (route) =>
    route.fulfill({ contentType: 'application/pdf', body: Buffer.from(await pdf.save()) }),
  );
  await openContractFixture(page, 'document-viewer', { stylesheet: true });
  const opener = page.getByRole('button', { name: 'Dokument öffnen' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Rechnung 17.pdf' });
  await expect(dialog.locator('iframe')).toBeVisible();
  const expand = dialog.getByRole('button', { name: 'Vollbild' });
  const open = dialog.getByRole('link', { name: 'Neuer Tab' });
  const download = dialog.getByRole('button', { name: 'Herunterladen' });
  const region = dialog.getByRole('region', { name: 'Vorschau Rechnung 17.pdf' });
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
  await expect(dialog.locator('iframe')).toHaveAttribute('title', 'Rechnung 17.pdf');
  await expect(open).toHaveAttribute('href', 'http://localhost/contract.pdf');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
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
      const dialog = page.getByRole('dialog', { name: 'Rechnung 17.pdf' });
      await expect(dialog.locator('iframe')).toBeVisible();
      await page.screenshot({ path: test.info().outputPath(`pdf-${width}-${theme}.png`) });
      await expectNoAxeViolations(page, 'PDF document viewer', { include: '[role="dialog"]' });
    });
  }
}
