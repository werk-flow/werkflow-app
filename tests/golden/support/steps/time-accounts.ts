import type { Locator, Page } from '@playwright/test';
import { confirmed, datePickerDigits, SHARED_COPY, typeIntoDatePicker } from './shared';
import { TIME_AREA_HEADER } from './time-area';

/** Time rules, the opening and correction of time accounts, and an employee's own account (P1-23). */

/** Copy of the time rules and time accounts (P1-23). */
export const TIME_ACCOUNT_COPY = {
  policyForm: 'Arbeitszeitregel',
  policyName: 'Name',
  policyValidFrom: SHARED_COPY.field.validFrom,
  confirmDefaultPolicy: 'Standardversion bestätigen',
  createExceptionPolicy: 'Neue Ausnahmeregel anlegen',
  openingDate: 'Eröffnungsdatum',
  openingForm: 'Zeitkonten eröffnen',
  newOpeningDate: 'Neues Eröffnungsdatum',
  correctOpeningDate: 'Datum korrigieren',
  openingDateDialog: 'Eröffnungsdatum korrigieren',
  correctAccount: 'Zeitkonto korrigieren',
  openingDateLocked: 'Ein abgeschlossener Monat hängt von diesem Datum ab.',
  allAccountsOpen: 'Alle Zeitkonten sind eröffnet.',
  bueroMayRequest: 'Büro-Nutzer können Korrekturen',
  adjustmentHours: 'Stunden der Korrektur',
  adjustmentReason: SHARED_COPY.field.reason,
  adjustmentKind: 'Korrektur',
  reject: 'Ablehnen',
  movements: 'Kontobewegungen',
} as const;

/** The label of one policy version in the assignment buttons and the policy list. */
export function policyVersionLabel(policyName: string, version: number): string {
  return `${policyName} · V${version}`;
}

/** The policy form: the default version and exception policies. */
function timePolicyForm(settings: Locator): Locator {
  return settings.getByRole('form', { name: TIME_ACCOUNT_COPY.policyForm });
}

/** Confirms the default policy version from a date. */
export async function confirmDefaultTimePolicy(settings: Locator, validFrom: string): Promise<void> {
  const form = timePolicyForm(settings);
  await typeIntoDatePicker(form, TIME_ACCOUNT_COPY.policyValidFrom, datePickerDigits(validFrom));
  await form.getByRole('button', { name: TIME_ACCOUNT_COPY.confirmDefaultPolicy }).click();
}

/** Creates a named exception policy from a date. */
export async function createExceptionTimePolicy(
  settings: Locator,
  input: { name: string; validFrom: string },
): Promise<void> {
  const form = timePolicyForm(settings);
  await form.getByLabel(TIME_ACCOUNT_COPY.policyName).fill(input.name);
  await typeIntoDatePicker(form, TIME_ACCOUNT_COPY.policyValidFrom, datePickerDigits(input.validFrom));
  await form.getByRole('button', { name: TIME_ACCOUNT_COPY.createExceptionPolicy }).click();
}

function openingBalanceLabel(employeeName: string): string {
  return `Anfangssaldo für ${employeeName}`;
}

// One list row per person inside the opening form.
function openingBalanceRow(settings: Locator, employeeName: string): Locator {
  return confirmed(settings.locator('[data-slot="list-row"]')).filter({
    has: settings.page().getByLabel(openingBalanceLabel(employeeName)),
  });
}

/** Types the shared opening date and one person's balance as „±HH:MM“. */
export async function fillOpeningBalance(
  settings: Locator,
  employeeName: string,
  input: { openedOn: string; balance: string },
): Promise<void> {
  const form = settings.getByRole('region', { name: TIME_ACCOUNT_COPY.openingForm });
  await typeIntoDatePicker(form, TIME_ACCOUNT_COPY.openingDate, datePickerDigits(input.openedOn));
  await openingBalanceRow(settings, employeeName)
    .getByLabel(openingBalanceLabel(employeeName))
    .fill(input.balance);
}

/** The open action of one person's missing time account. */
export function openAccountButton(settings: Locator, employeeName: string): Locator {
  return openingBalanceRow(settings, employeeName).getByRole('button', {
    name: `Zeitkonto für ${employeeName} eröffnen`,
  });
}

/** A correction of one person's opened time account, offered in the person's row. */
export function timeAccountCorrectionButton(
  settings: Locator,
  employeeName: string,
  correction: 'correctAccount' | 'correctOpeningDate',
): Locator {
  return confirmed(settings.locator('[data-slot="list-row"]'))
    .filter({ has: settings.page().getByText(employeeName, { exact: true }) })
    .getByRole('button', { name: TIME_ACCOUNT_COPY[correction], exact: true });
}

/** The dialog that requests a change of one time account's balance. */
export function timeAccountAdjustmentDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: TIME_ACCOUNT_COPY.correctAccount, exact: true });
}

/** The dialog that corrects one time account's opening date. */
export function openingDateDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: TIME_ACCOUNT_COPY.openingDateDialog, exact: true });
}

/** Corrects the opening date of one person's opened time account with a reason. */
export async function correctOpeningDate(
  settings: Locator,
  employeeName: string,
  input: { openedOn: string; reason: string },
): Promise<void> {
  await timeAccountCorrectionButton(settings, employeeName, 'correctOpeningDate').click();
  const dialog = openingDateDialog(settings.page());
  await typeIntoDatePicker(dialog, TIME_ACCOUNT_COPY.newOpeningDate, datePickerDigits(input.openedOn));
  await dialog.getByLabel(`Korrekturgrund des Eröffnungsdatums für ${employeeName}`).fill(input.reason);
  await dialog.getByRole('button', { name: TIME_ACCOUNT_COPY.correctOpeningDate }).click();
}

/** The history line of one opening date correction, dates as `YYYY-MM-DD`. */
export function openingDateCorrectionText(previous: string, corrected: string, reason: string): string {
  const german = (date: string): string => date.split('-').reverse().join('.');
  return `Korrigiert von ${german(previous)} auf ${german(corrected)} · ${reason}`;
}

/** Assigns a policy version to one person from a date. */
export async function assignTimePolicy(
  settings: Locator,
  employeeName: string,
  input: { policyLabel: string; validFrom: string },
): Promise<void> {
  const dateName = `Regel gültig ab für ${employeeName}`;
  await employeeRuleButton(settings, employeeName).click();
  const dialog = settings
    .page()
    .getByRole('dialog', { name: 'Regel ändern', exact: true })
    .filter({ has: settings.page().getByRole('group', { name: dateName, exact: true }) });
  await typeIntoDatePicker(dialog, dateName, datePickerDigits(input.validFrom));
  await dialog.getByRole('button', { name: input.policyLabel }).click();
}

export function employeeRuleButton(settings: Locator, employeeName: string): Locator {
  return confirmed(settings.getByRole('button', { name: `Regel ändern für ${employeeName}`, exact: true }));
}

/** Requests a manual adjustment of one person's time account in its open dialog. */
export async function requestTimeAccountAdjustment(
  dialog: Locator,
  employeeName: string,
  input: { hours: string; reason: string; effectiveDate: string },
): Promise<void> {
  const dateName = `Wirksamkeitsdatum für ${employeeName}`;
  await dialog
    .getByRole('textbox', { name: `${TIME_ACCOUNT_COPY.adjustmentHours} für ${employeeName}`, exact: true })
    .fill(input.hours);
  await dialog.getByLabel(TIME_ACCOUNT_COPY.adjustmentReason).fill(input.reason);
  await typeIntoDatePicker(dialog, dateName, datePickerDigits(input.effectiveDate));
  await dialog.getByRole('button', { name: TIME_ACCOUNT_COPY.adjustmentKind, exact: true }).click();
}

/** Rejects one person's pending adjustment with a reason. */
export async function rejectTimeAccountAdjustment(
  settings: Locator,
  employeeName: string,
  reason: string,
): Promise<void> {
  const form = settings.getByRole('form', { name: `Entscheidung für ${employeeName}`, exact: true });
  await form.getByLabel(`Entscheidungsgrund für ${employeeName}`).fill(reason);
  await form.getByRole('button', { name: TIME_ACCOUNT_COPY.reject }).click();
}

/** The headings of the employee's own time account page. */
export function timeAccountHeadings(page: Page): { account: Locator; monthlyCloses: Locator } {
  return {
    account: page.getByRole('heading', { name: TIME_ACCOUNT_COPY.movements, exact: true }),
    monthlyCloses: page.getByRole('heading', { name: TIME_AREA_HEADER.subpageHeading, exact: true }),
  };
}
