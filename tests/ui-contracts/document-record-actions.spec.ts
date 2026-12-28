import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test('a document search is separate from linking the selected files', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 680 });
  await openContractFixture(page, 'office-files', { stylesheet: true, heading: 'Dokumente & Bilder' });
  await page.getByRole('button', { name: 'Verknüpfen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Vorhandenes Dokument verknüpfen', exact: true });
  const row = dialog.getByRole('button', { name: /^Plan.pdf/ });
  await expect(row).toHaveAttribute('aria-pressed', 'false');
  await row.click();
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('status')).toHaveText('1 ausgewählt');
  await dialog.getByLabel('Dokument suchen', { exact: true }).press('Enter');
  expect(await page.evaluate(() => window.uiContractAttached)).toEqual([]);
  const actions = dialog.locator('[data-pattern-region="actions"]');
  await expect(actions.getByRole('button', { name: 'Verknüpfen', exact: true })).toBeInViewport();
  await actions.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractAttached)).toEqual([]);
});

test('the record rename form keeps its actions together and submits once on Enter', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 680 });
  await page.addInitScript(() => {
    window.uiContractFiles = ['Angebot.pdf'];
  });
  await openContractFixture(page, 'office-files', { stylesheet: true, heading: 'Dokumente & Bilder' });
  await page.getByRole('button', { name: 'Dateiaktionen öffnen', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Umbenennen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Datei umbenennen', exact: true });
  const actions = dialog.locator('[data-pattern-region="actions"]');
  await expect(actions.getByRole('button')).toHaveText(['Abbrechen', 'Umbenennen']);
  const field = dialog.getByRole('textbox', { name: 'Dateiname' });
  await field.fill('Angebot Bad.pdf');
  await field.press('Enter');
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractRenamed)).toEqual(['Angebot Bad.pdf']);
});
