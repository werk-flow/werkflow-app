import { expect, type Locator, type Page } from '@playwright/test';
import { PAYROLL_EXPORT_STATE_LABELS } from '../../../../lib/time-accounts/presentation';
import { confirmed } from './shared';
import { PERIOD_COPY, periodPreparationButton, periodPreparationDialog } from './time-area';

/** Periods, their findings and close, the payroll mapping and the export (P1-23). */

/** Copy of a period, its close and its payroll export (P1-23). */
const PERIOD_DETAIL_COPY = {
  findings: 'Prüfhinweise',
  closeMonth: 'Monat abschließen',
  createExport: 'Deterministisches ZIP erzeugen',
  reopenForm: 'Periode wieder öffnen',
  reopen: 'Wieder öffnen',
  confirmDefaultMapping: 'Zuordnung bestätigen',
} as const;

/** The definition terms of one monthly result in the narrow layout. */
const MONTHLY_RESULT_TERMS = ['Soll', 'Gewertet', 'Differenz', 'Schlusssaldo', 'Sollquelle'] as const;

/** A dated version line of the policy and of the payroll mapping. */
export function timeAccountVersionText(version: number): string {
  return `Version ${version}`;
}

/** The payroll mapping's current version in the settings card description. */
export function currentMappingText(version: number): string {
  return `Aktuell: ${timeAccountVersionText(version)}`;
}

/** One payroll export line of a closed period. */
export function payrollExportText(version: number, state: keyof typeof PAYROLL_EXPORT_STATE_LABELS): string {
  return `${timeAccountVersionText(version)} · ${PAYROLL_EXPORT_STATE_LABELS[state]}`;
}

/** Confirms the proposed payroll codes as the first mapping version. */
export function confirmDefaultMappingButton(settings: Locator): Locator {
  return settings.getByRole('button', { name: PERIOD_DETAIL_COPY.confirmDefaultMapping });
}

/** Prepares (or recalculates) the period of one month from the period list. */
export async function preparePeriodMonth(page: Page, month: string): Promise<void> {
  await page.goto('/zeiterfassung/perioden');
  await submitPeriodMonth(page, month);
}

/** The picker accepts ISO month input and commits the German form on blur. */
export async function submitPeriodMonth(page: Page, month: string): Promise<void> {
  await periodPreparationButton(page).click();
  const dialog = periodPreparationDialog(page);
  const field = dialog.getByRole('textbox', { name: PERIOD_COPY.month, exact: true });
  await expect(field).toHaveValue(/^\d{2}\.\d{4}$/);
  await field.fill(month);
  await field.blur();
  await expect(field).toHaveValue(`${month.slice(5)}.${month.slice(0, 4)}`);
  await dialog.getByRole('button', { name: PERIOD_COPY.preparePeriod, exact: true }).click();
}

/** The findings heading of a period detail. */
export function periodFindingsHeading(page: Page): Locator {
  return page.getByRole('heading', { name: PERIOD_DETAIL_COPY.findings });
}

/** The close action of a period detail. */
export function closeMonthButton(page: Page): Locator {
  return page.getByRole('button', { name: PERIOD_DETAIL_COPY.closeMonth });
}

/** The answer of a close pressed while blocking findings remain: it names them instead of closing. */
export function closeBlockedAlert(page: Page): Locator {
  return page
    .getByRole('main')
    .getByRole('alert')
    .filter({ hasText: /blockierende[r]? Hinweis/ });
}

/** The payroll export action of a closed period. */
export function createPayrollExportButton(page: Page): Locator {
  return page.getByRole('button', { name: PERIOD_DETAIL_COPY.createExport });
}

/** Reopens a closed period with a reason. */
export async function reopenPeriod(page: Page, reason: string): Promise<void> {
  const form = page.getByRole('form', { name: PERIOD_DETAIL_COPY.reopenForm });
  await form.getByRole('textbox').fill(reason);
  await form.getByRole('button', { name: PERIOD_DETAIL_COPY.reopen }).click();
}

/** The monthly results section of a period detail. */
export function monthlyResults(page: Page): Locator {
  return page.getByRole('region', { name: PERIOD_COPY.monthlyResults, exact: true });
}

/** One person's monthly result in the narrow (list) layout. */
export function monthlyResultListRow(results: Locator, employeeName: string): Locator {
  return confirmed(results.locator('[data-slot="list-row"]').filter({ hasText: employeeName }));
}

/** Every definition term one monthly result shows in the narrow layout. */
export function monthlyResultTerms(row: Locator): Locator[] {
  return MONTHLY_RESULT_TERMS.map((term) => row.locator('dt').filter({ hasText: new RegExp(`^${term}$`) }));
}

/** The approve action of one period finding. */
export function approveFindingButton(page: Page, findingId: string): Locator {
  return page.getByRole('main').getByTestId(`approve-finding-${findingId}`);
}

/** Proves no copy of the finding's approve action exists in the DOM. */
export async function expectNoApproveFindingButton(page: Page, findingId: string): Promise<void> {
  await expect(page.getByTestId(`approve-finding-${findingId}`)).toHaveCount(0);
}
