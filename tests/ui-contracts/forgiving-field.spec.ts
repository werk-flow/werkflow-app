import { expect, test } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'forgiving-field');
});

test('a typed field normalizes its value when it is left, and the caller receives it', async ({ page }) => {
  const phone = page.getByRole('textbox', { name: 'Telefon' });
  await phone.fill('0171/123-45.67');
  await expect(phone).toHaveValue('0171/123-45.67');
  await phone.blur();
  await expect(phone).toHaveValue('0171 123 45 67');
  await expect(page.getByTestId('phone-state')).toHaveText('0171 123 45 67');
  await expect(phone).toHaveAttribute('type', 'tel');
});

test('a problem shows when the field is left, never while typing, and leaves once the value is right', async ({
  page,
}) => {
  const iban = page.getByRole('textbox', { name: 'IBAN' });
  await iban.fill('DE88 3704 0044 0532 0130 00');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await iban.blur();
  await expect(page.getByRole('alert')).toHaveText('Diese IBAN stimmt nicht. Prüf sie bitte noch mal.');
  await expect(iban).toHaveAttribute('aria-invalid', 'true');

  await iban.fill('DE89 3704 0044 0532 0130 00');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(iban).not.toHaveAttribute('aria-invalid');
});

test('a limited field counts the characters left once a fifth or less remain', async ({ page }) => {
  const main = page.getByRole('main');
  const note = main.getByRole('textbox', { name: 'Notiz' });
  await note.fill('a'.repeat(31));
  await expect(main.getByText(/Zeichen$/)).toHaveCount(0);
  await note.fill('a'.repeat(32));
  await expect(main.getByText('Noch 8 Zeichen')).toBeVisible();
  await expect(note).toHaveAccessibleDescription('Noch 8 Zeichen');
  await note.fill('a'.repeat(39));
  await expect(main.getByText('Noch 1 Zeichen')).toBeVisible();
});
