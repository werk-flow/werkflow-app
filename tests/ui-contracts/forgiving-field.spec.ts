import { expect, test, type Locator, type Page } from '@playwright/test';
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

const dateForm = (page: Page): Locator => page.getByRole('region', { name: 'Termin', exact: true });
const formDate = (page: Page): Locator => dateForm(page).getByRole('group', { name: 'Termin am' });
const savedDates = (page: Page): Locator => page.getByLabel('Gespeicherte Termine');
/** Replaces the form's draft from another control while the date field keeps the focus. */
async function openRepair(page: Page): Promise<void> {
  await dateForm(page).getByRole('button', { name: 'Reparatur öffnen' }).dispatchEvent('click');
  await expect(page.getByLabel('Offener Termin')).toHaveText('Reparatur');
  await expect(formDate(page)).toBeFocused();
}

test('Enter in a date submits its form with the year still being typed, and not during a save', async ({
  page,
}) => {
  await formDate(page).focus();
  await page.keyboard.type('1511999');
  await page.keyboard.press('Enter');
  await expect(savedDates(page)).toHaveText('Wartung 0999-11-15');

  await expect(dateForm(page).getByRole('button', { name: 'Speichern', exact: true })).toBeDisabled();
  await page.keyboard.press('Enter');
  await dateForm(page).getByRole('button', { name: 'Speichern beantworten' }).click();
  await formDate(page).focus();
  await page.keyboard.press('Enter');
  await expect(savedDates(page)).toHaveText('Wartung 0999-11-15, Wartung 0999-11-15');
});

test('Enter in the calendar picks its day and submits nothing', async ({ page }) => {
  await formDate(page).focus();
  await formDate(page).getByRole('button', { name: 'Kalender öffnen' }).click();
  await page
    .getByRole('grid')
    .getByRole('button', { name: /17\. Dezember/ })
    .press('Enter');
  await expect(page.getByRole('grid')).toHaveCount(0);
  await expect(formDate(page)).toContainText('17.12.2026');
  await expect(savedDates(page)).toBeEmpty();
});

test('a draft replaced while the date has the focus is the one the next key changes', async ({ page }) => {
  await formDate(page).focus();
  await page.keyboard.press('ArrowUp');
  await expect(formDate(page)).toContainText('11.12.2026');
  await openRepair(page);
  await page.keyboard.press('ArrowUp');
  await expect(formDate(page)).toContainText('21.05.2027');
});

test('a year being typed outlives a replaced draft and changes nothing else in it', async ({ page }) => {
  await page.clock.install();
  await formDate(page).locator('[data-segment="year"]').click();
  await page.keyboard.type('202');
  await openRepair(page);
  await expect(formDate(page)).toContainText('20.05.202–');
  await page.clock.runFor(1000);
  await expect(formDate(page)).toContainText('20.05.0202');
  await expect(page.getByLabel('Offener Termin')).toHaveText('Reparatur');
});

test('a filter value that arrives late leaves the newer digits alone', async ({ page }) => {
  const filter = page.getByRole('region', { name: 'Filter', exact: true });
  const from = filter.getByRole('group', { name: 'Datum von' });
  const showNext = () => filter.getByRole('button', { name: 'Nächsten Stand zeigen' }).dispatchEvent('click');
  await from.focus();
  await page.keyboard.type('15');
  // The value of the first digit arrives after the second digit.
  await showNext();
  await expect(from).toContainText('01.12.2026');
  await page.keyboard.type('07');
  await page.keyboard.press('Enter');
  await showNext();
  await expect(from).toContainText('15.12.2026');
  await showNext();
  await expect(from).toContainText('15.07.2026');
  await expect(savedDates(page)).toBeEmpty();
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
