import { expect, type Locator, type Page, test } from '@playwright/test';
import { datePickerDigits, textInDom, typeIntoDatePicker } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// Missing time accounts open with one shared date and reason and one balance
// per person as „±HH:MM“. Enter in a balance opens that person's account only;
// Enter in the shared reason opens nothing. A balance that is no hours-and-minutes time marks
// and focuses its field and sends nothing. „Alle eröffnen“ shows its pending
// state in the first frame and sends every listed person in one write; a
// refusal stays at the form with the typed balances.
test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'time-account-bulk-opening');
});

const form = (page: Page): Locator => page.getByRole('region', { name: 'Zeitkonten eröffnen' });
const rowOf = (page: Page, employeeName: string): Locator =>
  form(page).locator('[data-slot="list-row"]').filter({ hasText: employeeName });
const balanceOf = (page: Page, employeeName: string): Locator =>
  rowOf(page, employeeName).getByRole('textbox', { name: `Anfangssaldo für ${employeeName}`, exact: true });
const openOne = (page: Page, employeeName: string): Locator =>
  rowOf(page, employeeName).getByRole('button', { name: `Zeitkonto für ${employeeName} eröffnen` });
const openAll = (page: Page): Locator => form(page).getByRole('button', { name: 'Alle eröffnen' });

test('a balance that is no ±HH:MM marks and focuses its field and sends nothing', async ({ page }) => {
  await balanceOf(page, 'Anna Anfang').fill('+12:30');
  await balanceOf(page, 'Bernd Beginn').fill('750');
  await openAll(page).click();

  await expect(balanceOf(page, 'Bernd Beginn')).toBeFocused();
  await expect(balanceOf(page, 'Bernd Beginn')).toHaveAttribute('aria-invalid', 'true');
  await expect(balanceOf(page, 'Anna Anfang')).not.toHaveAttribute('aria-invalid', 'true');
  await expect(balanceOf(page, 'Bernd Beginn')).toHaveAccessibleDescription(
    'Gib den Saldo als Std:Min an, etwa +12:30 oder -3:15.',
  );
  await expect(openAll(page)).toBeEnabled();
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);

  // One person's own button checks only that person's balance.
  await openOne(page, 'Anna Anfang').click();
  await expectHeldWrite(page, 'open-time-accounts');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    openedOn: '2026-09-01',
    reason: 'Einführung des Zeitkontos',
    openings: [{ employeeRecordId: 'contract-missing-anna', openingBalance: '+12:30' }],
  });
});

async function submitAll(page: Page): Promise<void> {
  await balanceOf(page, 'Anna Anfang').fill('+12:30');
  await balanceOf(page, 'Bernd Beginn').fill('-3:15');
  await openAll(page).click();
  await expect(openAll(page)).toBeDisabled();
  await expect(openAll(page)).toHaveAttribute('aria-busy', 'true');
  await expect(openOne(page, 'Anna Anfang')).toBeDisabled();
  await expectHeldWrite(page, 'open-time-accounts');
  await expect(page.getByRole('alert')).toHaveCount(0);
}

test('„Alle eröffnen“ is busy in its first frame and sends every person in one write', async ({ page }) => {
  await expect(textInDom(page, 'Eröffne die ersten im Bereich darüber.')).toBeVisible();
  await submitAll(page);
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    openedOn: '2026-09-01',
    reason: 'Einführung des Zeitkontos',
    openings: [
      { employeeRecordId: 'contract-missing-anna', openingBalance: '+12:30' },
      { employeeRecordId: 'contract-missing-bernd', openingBalance: '-3:15' },
    ],
  });
  await answerHeldWrite(page, null);
  await expect(page.getByRole('alert')).toContainText('2 Zeitkonten sind eröffnet.');
  await expect(textInDom(page, 'Alle Zeitkonten sind eröffnet.')).toBeVisible();
  await expect(textInDom(page, 'Noch keine Zeitkonten.')).toHaveCount(0);
  await expect(textInDom(page, 'Anna Anfang')).toBeVisible();
  await expect(textInDom(page, 'Bernd Beginn')).toBeVisible();
});

test("one person's refusal shows in their row, and stays once the row or the form is gone", async ({
  page,
}) => {
  await openOne(page, 'Bernd Beginn').click();
  await expectHeldWrite(page, 'open-time-accounts');
  await answerHeldWrite(page, 'opening_date_locked');
  await expect(rowOf(page, 'Bernd Beginn').getByRole('alert')).toContainText(
    'Ein abgeschlossener Monat endet an oder nach diesem Datum.',
  );
  await expect(page.getByRole('alert')).toHaveCount(1);
  await typeIntoDatePicker(form(page), 'Eröffnungsdatum', datePickerDigits('2026-10-15'));
  await expect(page.getByRole('alert')).toHaveCount(0);

  // Another session opens the account while this request runs.
  await openOne(page, 'Bernd Beginn').click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.calls.length)).toBe(2);
  await page.evaluate(() => {
    window.uiContractMissingAccounts = window.uiContractMissingAccounts.filter(
      ({ employeeName }) => employeeName !== 'Bernd Beginn',
    );
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(rowOf(page, 'Bernd Beginn')).toHaveCount(0);
  await answerHeldWrite(page, 'opening_date_locked');
  await expect(form(page).getByRole('alert')).toContainText(
    'Ein abgeschlossener Monat endet an oder nach diesem Datum.',
  );

  // The other session opens the last account too.
  await page.evaluate(() => {
    window.uiContractMissingAccounts = [];
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  await expect(textInDom(page, 'Alle Zeitkonten sind eröffnet.')).toBeVisible();
  await expect(textInDom(page, 'Noch keine Zeitkonten.')).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText(
    'Ein abgeschlossener Monat endet an oder nach diesem Datum.',
  );
});

test('a refused opening stays at the form with the typed balances', async ({ page }) => {
  await submitAll(page);
  await answerHeldWrite(page, 'opening_date_locked');
  await expect(page.getByRole('alert')).toContainText(
    'Ein abgeschlossener Monat endet an oder nach diesem Datum.',
  );
  await expect(balanceOf(page, 'Anna Anfang')).toHaveValue('+12:30');
  await expect(balanceOf(page, 'Bernd Beginn')).toHaveValue('-3:15');
  await expect(openAll(page)).toBeEnabled();
});

test('Enter in a balance opens only that person, and Enter in the reason opens nobody', async ({ page }) => {
  const reason = form(page).getByRole('textbox', { name: 'Grund', exact: true });
  await reason.press('Enter');
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);

  await balanceOf(page, 'Bernd Beginn').fill('-3:15');
  await balanceOf(page, 'Bernd Beginn').press('Enter');
  await expect(openOne(page, 'Bernd Beginn')).toHaveAttribute('aria-busy', 'true');
  await expect(openAll(page)).toBeDisabled();
  await expectHeldWrite(page, 'open-time-accounts');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    openedOn: '2026-09-01',
    reason: 'Einführung des Zeitkontos',
    openings: [{ employeeRecordId: 'contract-missing-bernd', openingBalance: '-3:15' }],
  });
});

test('a marked reason clears as soon as it is typed again', async ({ page }) => {
  const reason = form(page).getByRole('textbox', { name: 'Grund', exact: true });
  await reason.fill('');
  await openAll(page).click();
  await expect(reason).toBeFocused();
  await expect(reason).toHaveAttribute('aria-invalid', 'true');
  await reason.fill('Einführung');
  await expect(reason).not.toHaveAttribute('aria-invalid', 'true');
  await expect(form(page)).not.toContainText('Gib einen Grund für die Eröffnung an.');
});

test('an opening date more than ten years back marks and focuses the date and sends nothing', async ({
  page,
}) => {
  await typeIntoDatePicker(form(page), 'Eröffnungsdatum', datePickerDigits('2001-01-01'));
  await openAll(page).click();
  const date = form(page).getByRole('group', { name: 'Eröffnungsdatum' });
  await expect(date).toBeFocused();
  await expect(form(page)).toContainText('Das Eröffnungsdatum darf höchstens zehn Jahre zurückliegen.');
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);
});

test('an untouched opening date follows a moved suggestion, a picked date stays', async ({ page }) => {
  const date = form(page).getByRole('group', { name: 'Eröffnungsdatum' });
  const moveSuggestion = (start: string) =>
    page.evaluate((value) => {
      window.uiContractSuggestedStart = value;
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    }, start);
  // A month closed in another session moves the suggestion.
  await moveSuggestion('2026-10-01');
  await expect(date).toContainText('01.10.2026');

  await typeIntoDatePicker(form(page), 'Eröffnungsdatum', datePickerDigits('2026-10-15'));
  await moveSuggestion('2026-11-01');
  await expect(date).toContainText('15.10.2026');
});
