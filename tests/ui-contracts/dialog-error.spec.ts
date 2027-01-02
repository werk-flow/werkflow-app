import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test('a form error reveals itself on every refusal inside a phone dialog and never scrolls the page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openContractFixture(page, 'dialog-error', { stylesheet: true });
  await page.getByRole('button', { name: 'Auf der Seite ablehnen' }).click();
  await expect(page.getByRole('alert')).toBeAttached();
  await expect(page.getByRole('alert')).not.toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.getByRole('button', { name: 'Dialog öffnen' }).click();
  const dialog = page.getByRole('dialog');
  for (const attempt of [1, 2]) {
    await dialog.getByText('Position 1', { exact: true }).scrollIntoViewIfNeeded();
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Ablehnen' }).click();
    await expect(dialog.getByRole('alert'), `refusal ${attempt}`).toBeInViewport({ ratio: 1 });
  }
});
