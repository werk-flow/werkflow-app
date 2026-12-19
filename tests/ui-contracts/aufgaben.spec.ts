import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test('the own personnel actions keep their section and their one read while the overview loads', async ({
  page,
}) => {
  await openContractFixture(page, 'aufgaben');
  const section = page.getByTestId('personnel-own-actions');
  await expect(section).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.uiContractAufgaben.releaseOverview !== null)).toBe(true);
  // The task list is still loading: the loaded content and its marker do not exist yet.
  await expect(page.getByTestId('aufgaben-content')).toHaveCount(0);
  // A remount replaces this node; the same section keeps it.
  await section.evaluate((element) => element.setAttribute('data-contract-first-mount', ''));

  await page.evaluate(() => window.uiContractAufgaben.releaseOverview?.());
  await expect(page.getByTestId('aufgaben-content')).toHaveAttribute('data-loaded', 'true');
  await expect(section).toHaveAttribute('data-contract-first-mount');
  // The loaded marker still spans the personnel section.
  await expect(page.getByTestId('aufgaben-content').getByTestId('personnel-own-actions')).toBeVisible();
  expect(await page.evaluate(() => window.uiContractAufgaben.ownActionReads)).toBe(1);
});
