import { discardDialogEdits } from './dialog-actions';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { datePickerDigits, typeIntoDatePicker } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { timeAccountRow } from './time-account-rows';

// The opening date is corrected in a dialog from the account's row. It shows
// its pending state in the first frame and keeps its values while the write is
// open. A refusal stays in the dialog with its reason; an accepted correction
// closes it, confirms with the banner, and the re-rendered row shows the new
// date and the history line with the reason.
const row = (page: Page): Locator => timeAccountRow(page, 'Kevin Kontrakt');
const dialog = (page: Page): Locator => page.getByRole('dialog', { name: 'Eröffnungsdatum korrigieren' });
const reason = (page: Page): Locator =>
  dialog(page).getByRole('textbox', {
    name: 'Korrekturgrund des Eröffnungsdatums für Kevin Kontrakt',
    exact: true,
  });

const date = (page: Page): Locator =>
  dialog(page).getByRole('group', { name: 'Neues Eröffnungsdatum für Kevin Kontrakt' });

async function openDialog(page: Page): Promise<Locator> {
  await openContractFixture(page, 'time-account-list', { stylesheet: true });
  await row(page).getByRole('button', { name: 'Datum korrigieren' }).click();
  return dialog(page).getByRole('button', { name: 'Datum korrigieren' });
}

async function submitCorrection(page: Page): Promise<Locator> {
  const submit = await openDialog(page);
  await expect(date(page)).toBeInViewport({ ratio: 1 });
  await expect(submit).toBeInViewport({ ratio: 1 });
  await reason(page).fill('Konto ab September führen');
  await submit.click();
  await expect(submit).toBeDisabled();
  await expect(submit).toHaveAttribute('aria-busy', 'true');
  await expectHeldWrite(page, 'correct-opening-date');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    accountId: 'contract-account',
    openedOn: '2026-09-01',
    reason: 'Konto ab September führen',
  });
  await expect(page.getByRole('alert')).toHaveCount(0);
  return submit;
}

test('a refused date stays in the dialog, and the next correction starts from the proposed one', async ({
  page,
}) => {
  const submit = await submitCorrection(page);
  await answerHeldWrite(page, 'opening_date_locked');
  await expect(page.getByRole('alert')).toContainText('Ein abgeschlossener Monat hängt von diesem Datum ab.');
  await expect(reason(page)).toHaveValue('Konto ab September führen');
  await typeIntoDatePicker(
    dialog(page),
    'Neues Eröffnungsdatum für Kevin Kontrakt',
    datePickerDigits('2026-10-15'),
  );
  await submit.click();
  await expect.poll(() => page.evaluate(() => window.uiContractWrites.calls.length)).toBe(2);
  await answerHeldWrite(page, 'opening_date_locked');
  await expect(page.getByRole('alert')).toContainText('Ein abgeschlossener Monat hängt von diesem Datum ab.');
  await expect(date(page)).toContainText('15.10.2026');
  await dialog(page).getByRole('button', { name: 'Abbrechen' }).click();
  await expect(row(page)).toContainText('Eröffnet am 29.10.2026');
  const correct = row(page).getByRole('button', { name: 'Datum korrigieren' });
  await expect(correct).toBeFocused();
  await correct.click();
  await expect(date(page)).toContainText('01.09.2026');
  await expect(reason(page)).toHaveValue('');
});

test('a missing date or reason marks and focuses its field and sends nothing', async ({ page }) => {
  // The calendar opens on the current month, so it shows the suggested day.
  await page.clock.install({ time: new Date('2026-09-09T10:00:00Z') });
  const submit = await openDialog(page);
  await submit.click();
  await expect(reason(page)).toBeFocused();
  await expect(reason(page)).toHaveAccessibleDescription(/Gib einen Grund für die Korrektur an\./);
  await reason(page).fill('K');
  await expect(page.getByRole('alert')).toHaveCount(0);

  const pickDay = async (day: Locator): Promise<void> => {
    await date(page).getByRole('button', { name: 'Kalender öffnen' }).click();
    await day.getByRole('button').click();
  };
  await pickDay(page.getByRole('gridcell', { selected: true }));
  await submit.click();
  await expect(dialog(page).getByRole('alert')).toHaveText('Wähle das Eröffnungsdatum.');
  await expect(date(page)).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);
  await pickDay(page.getByRole('gridcell', { name: '15' }));
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('an accepted correction shows the new date and the history line', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await submitCorrection(page);
  await answerHeldWrite(page, null);
  await expect(page.getByRole('alert')).toContainText(
    'Das Eröffnungsdatum ist korrigiert. Bereite betroffene Monate neu vor.',
  );
  await expect(dialog(page)).toHaveCount(0);
  await expect(row(page)).toContainText('Eröffnet am 01.09.2026');
  await expect(row(page)).toContainText(
    'Korrigiert von 29.10.2026 auf 01.09.2026 · Konto ab September führen',
  );
  await expect(row(page).getByRole('button', { name: 'Datum korrigieren' })).toBeFocused();
});

test('a closed month locks the date, and a dialog that is already open keeps its entries', async ({
  page,
}) => {
  await openDialog(page);
  await reason(page).fill('Konto ab September führen');
  await page.evaluate(() => {
    window.uiContractTimeAccounts = window.uiContractTimeAccounts.map((account) => ({
      ...account,
      canCorrectOpenedOn: false,
    }));
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  });
  // The server refuses the correction, so the draft stays until it is sent or left.
  await expect(row(page).getByText('Ein abgeschlossener Monat', { exact: false })).toHaveCount(1);
  await expect(reason(page)).toHaveValue('Konto ab September führen');
  await discardDialogEdits(page);
  await expect(row(page)).toContainText('Ein abgeschlossener Monat hängt von diesem Datum ab.');
  await expect(row(page).getByRole('button')).toHaveText(['Zeitkonto korrigieren']);
});

test('Büro sees neither the opening date nor its correction', async ({ page }) => {
  await openContractFixture(page, 'time-account-list-buero');
  await expect(row(page)).toContainText('Saldo 0:00 Std.');
  await expect(row(page)).not.toContainText('Eröffnet am');
  await expect(row(page).getByRole('button')).toHaveText(['Zeitkonto korrigieren']);
});

test('Enter in the opening date sends the correction as typed', async ({ page }) => {
  await openDialog(page);
  await reason(page).fill('Konto ab August führen');
  await date(page).focus();
  await page.keyboard.type('15082026');
  await page.keyboard.press('Enter');
  await expectHeldWrite(page, 'correct-opening-date');
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toMatchObject([
    { input: { openedOn: '2026-08-15', reason: 'Konto ab August führen' } },
  ]);
});

test('an opening date before 1900 stays in the dialog with its reason, and nothing is sent', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-09-09T10:00:00Z') });
  const submit = await openDialog(page);
  await reason(page).fill('Konto ab August führen');
  // The dialog names an emptied date itself; the date field names a year before 1900. One shows at a time.
  await date(page).getByRole('button', { name: 'Kalender öffnen' }).click();
  await page.getByRole('gridcell', { selected: true }).getByRole('button').click();
  await submit.click();
  await expect(dialog(page).getByRole('alert')).toHaveText('Wähle das Eröffnungsdatum.');
  await expect(date(page)).toBeFocused();

  await page.keyboard.type('1508202');
  await submit.click();
  await expect(dialog(page).getByRole('alert')).toHaveText('Bitte wähle ein gültiges Datum.');
  await expect(date(page)).toHaveAccessibleDescription(/Bitte wähle ein gültiges Datum\./);
  await expect(date(page)).toBeFocused();
  await expect(reason(page)).toHaveValue('Konto ab August führen');
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);

  await page.keyboard.type('15082026');
  await expect(dialog(page).getByRole('alert')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expectHeldWrite(page, 'correct-opening-date');
});
