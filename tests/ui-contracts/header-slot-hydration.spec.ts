import { expect, test } from '@playwright/test';
import { openHydrationFixture } from './open-fixture';

test('the server page stays while its code is under way and its header slot registers', async ({ page }) => {
  await openHydrationFixture(page, 'header-slot-hydration');
  const list = page.getByRole('main').getByText('Liste der Aufträge');
  await expect(page).toHaveTitle('Kopf übernommen');
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(list).toBeVisible();

  await page.evaluate(() => window.hydrationContract.codeArrives?.());
  await expect(page.getByRole('banner').getByRole('status', { name: 'Anzahl' })).toHaveText('12 Aufträge');
  await expect(list).toBeVisible();
});
