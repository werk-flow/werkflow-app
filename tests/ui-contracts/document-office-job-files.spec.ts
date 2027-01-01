import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test('office photo groups count only images, keep each file action and leave the plan in view', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractFiles = ['Einbau.jpg', 'Plan.pdf', 'Anschluss.jpg'];
  });
  await openContractFixture(page, 'office-files', { stylesheet: true, heading: 'Dokumente & Bilder' });
  const files = page.getByRole('region', { name: /^Dokumente & Bilder/ });
  await expect(files.getByText('3', { exact: true })).toBeVisible();
  const photos = files.getByRole('button', { name: /^2 Fotos/ });
  await expect(photos).toHaveAttribute('aria-expanded', 'true');
  await expect(files.getByRole('button', { name: 'Dateiaktionen öffnen', exact: true })).toHaveCount(3);
  await photos.click();
  await expect(files.getByRole('button', { name: /^Plan\.pdf/ })).toBeVisible();
  await expect(files.getByRole('button', { name: 'Dateiaktionen öffnen', exact: true })).toHaveCount(1);
  await photos.click();
  await expect(files.getByRole('button', { name: /^Anschluss\.jpg/ })).toBeVisible();
  await page.evaluate(() => window.uiContractLoseFile('Einbau.jpg'));
  await expect(photos).toHaveCount(0);
  await expect(files.getByText('2', { exact: true })).toBeVisible();
  await expect(files.getByRole('button', { name: /^Anschluss\.jpg/ })).toBeVisible();
});

test('a project keeps its job files in order without a second disclosure', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractFiles = ['Einbau.jpg', 'Plan.pdf', 'Anschluss.jpg'];
  });
  await openContractFixture(page, 'project-files', { heading: 'Dokumente & Bilder' });
  const files = page.getByRole('region', { name: 'Dokumente & Bilder', exact: true });
  await files.getByRole('button', { name: /^Bad erneuern/ }).click();
  await expect(files.locator('[data-slot="list-row"]')).toContainText([
    'Einbau.jpg',
    'Plan.pdf',
    'Anschluss.jpg',
  ]);
  await expect(files.getByRole('button', { name: /^2 Fotos/ })).toHaveCount(0);
});
