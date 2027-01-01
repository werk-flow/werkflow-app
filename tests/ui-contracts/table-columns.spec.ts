import { expect, test, type Locator } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'table-columns', { stylesheet: true });
});

/** Playwright counts a transparent element as visible. */
async function expectSeen(icon: Locator) {
  await expect(icon).toBeVisible();
  expect(await icon.evaluate((element) => element.checkVisibility({ opacityProperty: true }))).toBe(true);
}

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

test('the sorted heading shows an arrow in both directions, and the two differ', async ({ page }) => {
  const heading = page.getByRole('columnheader', { name: 'Name' });
  const arrow = heading.locator('svg');
  await expect(heading).toHaveAttribute('aria-sort', 'ascending');
  await expectSeen(arrow);
  const ascending = await arrow.innerHTML();
  await heading.getByRole('button').click();
  await expect(heading).toHaveAttribute('aria-sort', 'descending');
  await expectSeen(arrow);
  expect(await arrow.innerHTML()).not.toBe(ascending);
  await expect(page.getByRole('columnheader', { name: 'Stunden' }).locator('svg')).toHaveCount(0);
});
