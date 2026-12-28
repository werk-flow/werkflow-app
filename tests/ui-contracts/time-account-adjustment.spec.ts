import { expect, type Locator, type Page, test } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { timeAccountRow } from './time-account-rows';

// A correction, expiry or payout takes its hours as „±HH:MM“, like the
// opening balance, in a dialog from the account's row. Plain minutes, a zero,
// blank hours or a blank reason mark their fields, focus the first and send
// nothing; no browser bubble runs first. Typing clears a mark. A valid value is sent as typed with
// the clicked kind, and the server parses it again.
const row = (page: Page): Locator => timeAccountRow(page, 'Kevin Kontrakt');
const dialog = (page: Page): Locator => page.getByRole('dialog', { name: 'Zeitkonto korrigieren' });
const openDialog = (page: Page): Promise<void> =>
  row(page).getByRole('button', { name: 'Zeitkonto korrigieren' }).click();
const hours = (page: Page): Locator =>
  dialog(page).getByRole('textbox', { name: 'Stunden der Korrektur für Kevin Kontrakt', exact: true });
const kind = (page: Page, label: string): Locator =>
  dialog(page).getByRole('button', { name: label, exact: true });

const reason = (page: Page): Locator =>
  dialog(page).getByRole('textbox', { name: 'Korrekturgrund für Kevin Kontrakt', exact: true });

const dateGroup = (page: Page): Locator =>
  dialog(page).getByRole('group', { name: 'Wirksamkeitsdatum für Kevin Kontrakt' });

/** Picks a day of the suggested month in the dialog's date picker, by the day's full name. */
async function pickDay(page: Page, dayName: string): Promise<void> {
  await dateGroup(page).getByRole('button', { name: 'Kalender öffnen' }).click();
  await page.getByRole('button', { name: dayName, exact: true }).click();
}

async function fillReason(page: Page): Promise<void> {
  await reason(page).fill('Überstunden aus dem Altsystem');
}

for (const decision of [
  { button: 'Ablehnen', value: 'rejected', banner: 'Der Antrag ist abgelehnt.' },
  { button: 'Freigeben', value: 'approved', banner: 'Der Antrag ist freigegeben.' },
]) {
  test(`„${decision.button}“ sends the request, its version and the reason`, async ({ page }) => {
    await openContractFixture(page, 'time-account-approvals');
    const form = page.getByRole('form', { name: 'Entscheidung für Kevin Kontrakt', exact: true });
    const why = form.getByRole('textbox', { name: 'Entscheidungsgrund für Kevin Kontrakt' });
    const button = form.getByRole('button', { name: new RegExp(`${decision.button}$`) });

    // Without a reason nothing is sent; Enter in the reason decides nothing.
    await button.click();
    await expect(why).toBeFocused();
    await expect(why).toHaveAccessibleDescription(/Gib einen Entscheidungsgrund an\./);
    await why.fill('Geprüft');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await why.press('Enter');
    expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);

    await button.click();
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expectHeldWrite(page, 'decide-adjustment');
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
      requestId: 'contract-request-decidable',
      expectedVersion: '3',
      reason: 'Geprüft',
      decision: decision.value,
    });
    await answerHeldWrite(page, 'request_not_pending');
    await expect(form.getByRole('alert')).toContainText('Dieser Antrag ist bereits entschieden.');
    await expect(why).toHaveValue('Geprüft');

    await button.click();
    await expectHeldWrite(page, 'decide-adjustment', 'decide-adjustment');
    await answerHeldWrite(page, null);
    await expect(page.getByRole('alert')).toContainText(decision.banner);
    await expect(form).toHaveCount(0);
  });
}

test('an open request names its kind, and its proposer can only withdraw it', async ({ page }) => {
  await openContractFixture(page, 'time-account-approvals');
  const payout = timeAccountRow(page, 'Auszahlung · 02.11.2026 · Auszahlung mit dem Novemberlohn');
  const own = timeAccountRow(page, 'Verfall · 02.11.2026');
  await expect(payout).toBeVisible();
  await expect(own).toContainText('Wartet auf die Freigabe durch eine andere Person.');
  await expect(own.getByRole('button')).toHaveText(['Zurückziehen']);
  await own.getByRole('button').click();
  await expectHeldWrite(page, 'withdraw-adjustment');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
    requestId: 'contract-request-own',
    expectedVersion: '5',
  });
  await answerHeldWrite(page, null);
  await expect(page.getByRole('alert')).toContainText('Der Antrag ist zurückgezogen.');
  await expect(own).toHaveCount(0);
  await expect(payout).toBeVisible();
});

test.describe('the dialog of one account', () => {
  test.beforeEach(async ({ page }) => {
    // The fixture's form takes today as 2026-11-02, so the page's clock does too: the calendar opens on
    // the real month otherwise, and a date look-ahead run in December finds no November day to pick.
    await page.clock.install({ time: new Date('2026-11-02T10:00:00Z') });
    await openContractFixture(page, 'time-account-list', { stylesheet: true });
    await openDialog(page);
  });

  test('blank hours and a blank reason mark both fields and focus the hours', async ({ page }) => {
    await kind(page, 'Korrektur').click();
    await expect(hours(page)).toBeFocused();
    await expect(hours(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(reason(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog(page)).toContainText('Gib einen Grund für die Korrektur an.');
    expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);

    // Valid hours with the reason still blank move the focus to the reason.
    await hours(page).fill('+1:00');
    await kind(page, 'Korrektur').click();
    await expect(reason(page)).toBeFocused();
    await expect(hours(page)).not.toHaveAttribute('aria-invalid', 'true');
    expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);
  });

  test('plain minutes mark and focus the hours field and send nothing', async ({ page }) => {
    await expect(dialog(page).getByText('Stunden (Std:Min)')).toBeVisible();
    await fillReason(page);
    await hours(page).fill('750');
    await kind(page, 'Korrektur').click();

    await expect(hours(page)).toBeFocused();
    await expect(hours(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog(page)).toContainText('Gib die Stunden als Std:Min an, etwa +12:30 oder -3:15.');
    await expect(kind(page, 'Korrektur')).toBeEnabled();
    expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);

    await hours(page).fill('-12:30');
    await expect(hours(page)).not.toHaveAttribute('aria-invalid', 'true');
    await expect(dialog(page)).not.toContainText('Gib die Stunden als Std:Min an');
  });

  test('zero hours mark the field and send nothing', async ({ page }) => {
    await fillReason(page);
    await hours(page).fill('0:00');
    await kind(page, 'Auszahlung').click();
    await expect(hours(page)).toBeFocused();
    await expect(dialog(page)).toContainText('Eine Korrektur von 0:00 ändert den Saldo nicht.');
    expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);
  });

  test('valid hours are sent as typed with the clicked kind', async ({ page }) => {
    await fillReason(page);
    await hours(page).fill('-12:30');
    await kind(page, 'Verfall').click();
    await expect(kind(page, 'Verfall')).toHaveAttribute('aria-busy', 'true');
    await expect(kind(page, 'Auszahlung')).toBeDisabled();
    await expect(kind(page, 'Auszahlung')).not.toHaveAttribute('aria-busy', 'true');
    await expectHeldWrite(page, 'submit-adjustment');
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({
      accountId: 'contract-account',
      expectedVersion: '1',
      adjustmentKind: 'expiry',
      hours: '-12:30',
      effectiveDate: '2026-11-02',
      reason: 'Überstunden aus dem Altsystem',
    });
    await answerHeldWrite(page, null);
    await expect(page.getByRole('alert')).toContainText('Der Antrag ist gespeichert.');
    await expect(dialog(page)).toHaveCount(0);
    // The next opening starts empty. By keyboard, because the banner covers the row's button for a moment.
    await expect(row(page).getByRole('button', { name: 'Zeitkonto korrigieren' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(hours(page)).toHaveValue('');
  });

  test('Enter in a field chooses no kind and sends nothing', async ({ page }) => {
    await hours(page).fill('+1:00');
    await fillReason(page);
    await hours(page).press('Enter');
    await reason(page).press('Enter');
    await expect(dialog(page).getByRole('alert')).toHaveCount(0);
    await expect(kind(page, 'Korrektur')).toBeEnabled();
    expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);
  });

  test('closing the dialog ends the draft and its account version', async ({ page }) => {
    await hours(page).fill('-8:00');
    await dialog(page).getByRole('button', { name: 'Abbrechen' }).click();
    await expect(row(page).getByRole('button', { name: 'Zeitkonto korrigieren' })).toBeFocused();
    await page.evaluate(() => {
      window.uiContractTimeAccounts = window.uiContractTimeAccounts.map((account) => ({
        ...account,
        version: account.version + 1,
      }));
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    });
    await openDialog(page);
    await expect(hours(page)).toHaveValue('');
    await fillReason(page);
    await hours(page).fill('-8:00');
    await kind(page, 'Verfall').click();
    await expectHeldWrite(page, 'submit-adjustment');
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
      expectedVersion: '2',
    });
  });

  test('a draft keeps the account version it was typed against across a live refresh', async ({ page }) => {
    await fillReason(page);
    await hours(page).fill('-8:00');
    // Another session changes the balance: the refreshed row shows the new version.
    await page.evaluate(() => {
      window.uiContractTimeAccounts = window.uiContractTimeAccounts.map((account) => ({
        ...account,
        currentBalanceMinutes: 120,
        version: account.version + 1,
      }));
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    });
    await expect(dialog(page)).toContainText('Saldo +2:00 Std.');
    await kind(page, 'Auszahlung').click();
    await expectHeldWrite(page, 'submit-adjustment');
    // The server refuses the old version as stale instead of booking the payout against the new balance.
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
      expectedVersion: '1',
      hours: '-8:00',
    });
    await answerHeldWrite(page, 'stale_version');
    await expect(page.getByRole('alert')).toContainText('Lade die Seite neu und prüfe den Saldo.');

    // A retry of the unchanged draft is refused again: it still names the version it was typed against.
    await kind(page, 'Auszahlung').click();
    await expect.poll(() => page.evaluate(() => window.uiContractWrites.calls.length)).toBe(2);
    expect(await page.evaluate(() => window.uiContractWrites.calls[1]?.input)).toMatchObject({
      expectedVersion: '1',
    });
  });

  test('an emptied date marks the picker, focuses it and sends nothing; a picked date clears the mark', async ({
    page,
  }) => {
    await fillReason(page);
    await hours(page).fill('+1:00');
    await dateGroup(page).getByRole('button', { name: 'Kalender öffnen' }).click();
    // Picking the selected day again empties the date.
    await page.getByRole('gridcell', { selected: true }).getByRole('button').click();
    await kind(page, 'Korrektur').click();
    await expect(dateGroup(page)).toBeFocused();
    await expect(dateGroup(page)).toHaveAttribute('data-invalid', 'true');
    await expect(dateGroup(page)).toHaveAccessibleDescription(/Wähle das Datum, ab dem die Korrektur gilt\./);
    expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);

    await pickDay(page, 'Donnerstag, 5. November 2026');
    await expect(dateGroup(page)).not.toHaveAttribute('data-invalid', 'true');
    await expect(dialog(page)).not.toContainText('Wähle das Datum, ab dem die Korrektur gilt.');
  });

  test('each field error describes its control', async ({ page }) => {
    await hours(page).fill('750');
    await kind(page, 'Korrektur').click();
    await expect(hours(page)).toHaveAccessibleDescription(/Gib die Stunden als Std:Min an/);
    await expect(reason(page)).toHaveAccessibleDescription(/Gib einen Grund für die Korrektur an\./);
    expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);
  });

  test('a draft that only changed its date keeps the account version it was picked against', async ({
    page,
  }) => {
    await pickDay(page, 'Donnerstag, 5. November 2026');
    await page.evaluate(() => {
      window.uiContractTimeAccounts = window.uiContractTimeAccounts.map((account) => ({
        ...account,
        currentBalanceMinutes: 120,
        version: account.version + 1,
      }));
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    });
    await expect(dialog(page)).toContainText('Saldo +2:00 Std.');
    await fillReason(page);
    await hours(page).fill('-8:00');
    await kind(page, 'Auszahlung').click();
    await expectHeldWrite(page, 'submit-adjustment');
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
      expectedVersion: '1',
      effectiveDate: '2026-11-05',
    });
  });

  test('the next correction of a person starts from the proposed date, not from the last one', async ({
    page,
  }) => {
    await pickDay(page, 'Donnerstag, 5. November 2026');
    await fillReason(page);
    await hours(page).fill('-8:00');
    await kind(page, 'Auszahlung').click();
    await expectHeldWrite(page, 'submit-adjustment');
    expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toMatchObject({
      effectiveDate: '2026-11-05',
    });
    await answerHeldWrite(page, null);
    await expect(dialog(page)).toHaveCount(0);

    // The proposed date and the buttons that send it show together on a small phone.
    await page.setViewportSize({ width: 375, height: 667 });
    await openDialog(page);
    await expect(dateGroup(page)).toContainText('02.11.2026');
    await expect(dateGroup(page)).toBeInViewport({ ratio: 1 });
    await expect(kind(page, 'Auszahlung')).toBeInViewport({ ratio: 1 });
  });

  test('a refusal keeps the draft version and date even when the hours were emptied while it ran', async ({
    page,
  }) => {
    await pickDay(page, 'Donnerstag, 5. November 2026');
    await fillReason(page);
    await hours(page).fill('-8:00');
    await kind(page, 'Auszahlung').click();
    await expectHeldWrite(page, 'submit-adjustment');
    await hours(page).fill('');
    await answerHeldWrite(page, 'stale_version');
    await expect(page.getByRole('alert')).toContainText('Lade die Seite neu und prüfe den Saldo.');
    await page.evaluate(() => {
      window.uiContractTimeAccounts = window.uiContractTimeAccounts.map((account) => ({
        ...account,
        currentBalanceMinutes: 120,
        version: account.version + 1,
      }));
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    });
    await expect(dialog(page)).toContainText('Saldo +2:00 Std.');
    await hours(page).fill('-8:00');
    await kind(page, 'Auszahlung').click();
    await expect.poll(() => page.evaluate(() => window.uiContractWrites.calls.length)).toBe(2);
    expect(await page.evaluate(() => window.uiContractWrites.calls[1]?.input)).toMatchObject({
      expectedVersion: '1',
      effectiveDate: '2026-11-05',
    });
  });

  test('Enter in the date chooses no kind and sends nothing', async ({ page }) => {
    await fillReason(page);
    await hours(page).fill('+1:00');
    await dateGroup(page).focus();
    await page.keyboard.press('Enter');
    // A click after it is the first and only write, so the Enter before it sent none.
    await kind(page, 'Auszahlung').click();
    await expectHeldWrite(page, 'submit-adjustment');
    expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(1);
  });
});

async function openEmployeeRule(page: Page) {
  await page.getByRole('button', { name: 'Regel ändern für Kevin Kontrakt' }).click();
  const person = page.getByRole('dialog', { name: 'Regel ändern', exact: true });
  await expect(person).toHaveAccessibleDescription('Kevin Kontrakt · Ein Klick auf eine Regel weist sie zu.');
  return person;
}

test('Enter in the date assigns no individual rule, even when only one is offered', async ({ page }) => {
  await openContractFixture(page, 'time-account-individual-rule');
  const person = await openEmployeeRule(page);
  await person.getByRole('group', { name: 'Regel gültig ab für Kevin Kontrakt' }).focus();
  await page.keyboard.type('01122026');
  await page.keyboard.press('Enter');
  const rule = person.getByRole('button', { name: 'Teilzeit · V1', exact: true });
  await expect(rule).toBeEnabled();
  expect(await page.evaluate(() => window.uiContractWrites.calls.length)).toBe(0);

  await rule.click();
  await expectHeldWrite(page, 'assign-policy');
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toMatchObject([
    {
      input: {
        employeeRecordId: 'contract-worker-record',
        policyId: 'contract-exception',
        validFrom: '2026-12-01',
      },
    },
  ]);
});

test('a refused rule keeps the reason and allows a retry in the same dialog', async ({ page }) => {
  await openContractFixture(page, 'time-account-individual-rule', { stylesheet: true });
  const person = await openEmployeeRule(page);
  const reason = person.getByRole('textbox', { name: 'Grund der Regel für Kevin Kontrakt' });
  const assign = person.getByRole('button', { name: 'Teilzeit · V1' });
  await reason.fill('');
  await assign.click();
  await expect(reason).toBeFocused();
  await reason.fill('Teilzeit ab November');
  await assign.dblclick();
  await expectHeldWrite(page, 'assign-policy');
  await answerHeldWrite(page, 'refused');
  const answer = person.getByRole('alert');
  await expect(answer).toHaveText('Die Regel konnte nicht zugewiesen werden. Versuche es erneut.');
  await expect(reason).toHaveValue('Teilzeit ab November');
  await assign.click();
  await expectHeldWrite(page, 'assign-policy', 'assign-policy');
  await answerHeldWrite(page, null);
  await expect(person).toHaveCount(0);
});

test('an individual rule does not start before 1900', async ({ page }) => {
  await openContractFixture(page, 'time-account-individual-rule');
  const person = await openEmployeeRule(page);
  const date = person.getByRole('group', { name: 'Regel gültig ab für Kevin Kontrakt' });
  await date.focus();
  await page.keyboard.type('0112202');
  await person.getByRole('button', { name: 'Teilzeit · V1', exact: true }).click();
  await expect(person.getByText('Bitte wähle ein gültiges Datum.')).toBeVisible();
  await expect(date).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
});
