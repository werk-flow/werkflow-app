import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test('a count reveals invalid drafts and focuses its first rendered field, regardless of edit order', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'inventory-stock-count', { stylesheet: true });
  const first = page.getByRole('textbox', {
    name: 'Kupferrohr 15 mm WWWWWWWWWWWWWWWWWWWWWWW: gezählte Menge',
    exact: true,
  });
  const second = page.getByRole('textbox', { name: 'Rohrschelle 15 mm: gezählte Menge', exact: true });
  const search = page.getByRole('textbox', { name: 'Artikel in der Zählung suchen', exact: true });
  const review = page.getByRole('button', { name: 'Differenzen prüfen', exact: true });

  await second.fill('falsch');
  await first.fill('falsch');
  await search.fill('S-3');
  await expect(first).toHaveCount(0);
  await expect(second).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Siphon: gezählte Menge', exact: true })).toBeVisible();
  await review.click();

  await expect(search).toHaveValue('');
  await expect(first).toHaveAttribute('aria-invalid', 'true');
  await expect(second).toHaveAttribute('aria-invalid', 'true');
  await expect(first).toBeFocused();
  await expect(first).toHaveValue('falsch');
  await expect(second).toHaveValue('falsch');

  // A second submit, with the rows already visible, returns focus to the same first failure.
  await review.click();
  await expect(first).toBeFocused();
});
