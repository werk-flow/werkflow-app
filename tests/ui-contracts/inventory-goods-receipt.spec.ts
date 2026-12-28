import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test('a refused goods receipt keeps what was entered, and only a new opening starts from the open quantities', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'inventory-goods-receipt', { stylesheet: true });
  const opener = page.getByRole('button', { name: 'Wareneingang öffnen', exact: true });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Wareneingang buchen' });
  const place = dialog.getByRole('combobox', { name: 'Wohin geht die Ware?' });
  const note = dialog.getByRole('textbox', { name: 'Lieferschein-Nr.', exact: true });
  const first = dialog.getByRole('textbox', { name: 'Eingegangene Menge von Kupferrohr 15 mm', exact: true });
  const second = dialog.getByRole('textbox', {
    name: 'Eingegangene Menge von Rohrschelle 15 mm',
    exact: true,
  });
  await place.click();
  await page.getByRole('option', { name: 'Hauptlager', exact: true }).click();
  await note.fill('LS-1001');
  await first.fill('12,5');
  await second.fill('');
  // What the booking changes stands in the form before it is booked, without the skipped line.
  await expect(
    dialog.getByText('Der Bestand in Hauptlager steigt um: 12,5 Stück Kupferrohr 15 mm.'),
  ).toBeVisible();

  await dialog.getByRole('button', { name: 'Wareneingang buchen', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(place).toHaveText('Hauptlager');
  await expect(note).toHaveValue('LS-1001');
  await expect(first).toHaveValue('12,5');
  await expect(second).toHaveValue('');

  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(first).toHaveValue('25');
  await expect(second).toHaveValue('10');
  await expect(note).toHaveValue('');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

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
  // What the booking changes names no quantity with an error, and nothing while none is valid.
  await expect(dialog.getByText(/steigt um/)).toHaveCount(0);
  await second.fill('4');
  await expect(
    dialog.getByText('Der Bestand in Hauptlager steigt um: 4 Stück Rohrschelle 15 mm.'),
  ).toBeVisible();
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

test('Escape right after the submit does not close the dialog whose request runs', async ({ page }) => {
  await openContractFixture(page, 'inventory-goods-receipt', { stylesheet: true });
  await page.getByRole('button', { name: 'Wareneingang öffnen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Wareneingang buchen' });
  await dialog.getByRole('combobox', { name: 'Wohin geht die Ware?' }).click();
  await page.getByRole('option', { name: 'Hauptlager', exact: true }).click();
  const submit = dialog.getByRole('button', { name: 'Wareneingang buchen', exact: true });

  // Both inputs in one task: between two Playwright calls the form always had the time to report.
  const busy = await submit.evaluate(async (button) => {
    if (!(button instanceof HTMLElement)) throw new Error('The submit is no HTML button.');
    button.click();
    await Promise.resolve();
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    return button.closest('[role="dialog"]')?.getAttribute('aria-busy');
  });

  expect(busy, 'The dialog is pending when Escape arrives.').toBe('true');
  await expect(dialog.getByRole('alert')).toBeVisible();
});
