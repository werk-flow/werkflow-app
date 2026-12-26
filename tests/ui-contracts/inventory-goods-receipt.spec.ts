import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test('a goods receipt marks its invalid fields and focuses the first rendered one, regardless of edit order', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'inventory-goods-receipt', { stylesheet: true });
  await page.getByRole('button', { name: 'Wareneingang öffnen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Wareneingang buchen' });
  const place = dialog.getByRole('combobox', { name: 'Wohin geht die Ware?' });
  const first = dialog.getByRole('textbox', { name: 'Eingegangene Menge von Kupferrohr 15 mm', exact: true });
  const second = dialog.getByRole('textbox', {
    name: 'Eingegangene Menge von Rohrschelle 15 mm',
    exact: true,
  });
  const submit = dialog.getByRole('button', { name: 'Wareneingang buchen', exact: true });

  await second.fill('falsch');
  await first.fill('30');
  await submit.click();

  // The place comes first in the form, so it takes the focus before either quantity.
  await expect(place).toHaveAttribute('aria-invalid', 'true');
  await expect(first).toHaveAttribute('aria-invalid', 'true');
  await expect(second).toHaveAttribute('aria-invalid', 'true');
  await expect(place).toBeFocused();

  await place.click();
  await page.getByRole('option', { name: 'Hauptlager', exact: true }).click();
  await expect(place).not.toHaveAttribute('aria-invalid', 'true');
  // The closed list gives the focus back one timer later, and would take it from the button.
  await expect(place).toBeFocused();
  await submit.click();

  // The second line was edited first; focus still follows the rendered rows.
  await expect(first).toBeFocused();
  // An invalid field outside the form never takes the focus.
  const other = page.getByLabel('Andere Eingabe', { exact: true });
  await expect(other).toHaveCount(1);
  await expect(other).not.toBeFocused();
});

test('a refused receipt gives the focus back to the button that sent it', async ({ page }) => {
  await openContractFixture(page, 'inventory-goods-receipt', { stylesheet: true });
  await page.getByRole('button', { name: 'Wareneingang öffnen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Wareneingang buchen' });
  const place = dialog.getByRole('combobox', { name: 'Wohin geht die Ware?' });
  await place.click();
  await page.getByRole('option', { name: 'Hauptlager', exact: true }).click();
  // The closed list gives the focus back one timer later, and would take it from the button.
  await expect(place).toBeFocused();
  const submit = dialog.getByRole('button', { name: 'Wareneingang buchen', exact: true });

  // The form reports its request to the dialog with `useReportPending`.
  await submit.press('Enter');

  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(submit).toBeEnabled();
  await expect(submit).toBeFocused();
});
