import { expect, test } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

test('a refused vacation request shows its reason above the buttons on a phone, without scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'own-vacation', { stylesheet: true, extraCss: appFonts() });
  await page.getByRole('button', { name: 'Urlaub beantragen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Urlaub beantragen' });
  const submit = dialog.getByRole('button', { name: 'Antrag einreichen' });
  await expect(dialog.getByText('Urlaubstage werden berechnet…')).toBeVisible();
  await page.evaluate(() => window.uiContractOwnVacation.count?.());
  await submit.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.calls.length)).toBe(1);
  await page.evaluate(() => window.uiContractWrites.answer?.('overlap_conflict'));

  const reason = dialog.getByRole('alert');
  await expect(reason).toHaveText(/existiert bereits ein offener oder genehmigter Urlaubsantrag/);
  await expect(reason).toBeInViewport({ ratio: 1 });
  await expect(submit).toBeInViewport({ ratio: 1 });
  // The phone's sheet closes at its corner instead of a second button.
  await expect(dialog.getByRole('button', { name: 'Abbrechen' })).toBeHidden();
  // The fields are longer than their region, so a reason among them would need the scroll that did not happen.
  const fields = dialog.locator('[data-slot="dialog-body"]');
  expect(
    await fields.evaluate((body) => ({ long: body.scrollHeight > body.clientHeight, top: body.scrollTop })),
  ).toEqual({ long: true, top: 0 });
});
