import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'table-columns');
});

test('a number column shows zero as zero and a missing value as a dash named „keine Angabe“', async ({
  page,
}) => {
  const table = page.getByRole('table');
  const zero = table.getByRole('row', { name: /Heizung/ }).getByRole('cell', { name: '0', exact: true });
  await expect(zero).toBeVisible();
  const missing = table.getByRole('row', { name: /Bad/ }).getByRole('cell', { name: /keine Angabe/ });
  await expect(missing).toHaveText('–keine Angabe');
  await expect(missing.locator('[aria-hidden="true"]')).toHaveText('–');
});

test('only the sorted column shows an arrow', async ({ page }) => {
  const table = page.getByRole('table');
  await expect(table.getByRole('columnheader', { name: 'Name' }).locator('svg')).toHaveCount(1);
  await expect(table.getByRole('columnheader', { name: 'Stunden' }).locator('svg')).toHaveCount(0);
  await expect(table.getByRole('columnheader', { name: 'Stunden' })).toHaveAttribute('aria-sort', 'none');
});
