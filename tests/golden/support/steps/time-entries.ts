import { expect, type Locator, type Page } from '@playwright/test';
import {
  confirmed,
  expectBannerAfter,
  pageHeader,
  selectFromSearchable,
  SHARED_COPY,
  typeIntoDatePicker,
  typeIntoTimeInput,
} from './shared';
import { dismissDialog } from './interaction';
import { TIME_AREA_HEADER } from './time-area';

/** Recorded time under /zeiterfassung: the week, manual entries, the history, approvals and the company's rules. */

/** Copy of /zeiterfassung: the manual entry dialog, the history and the approvals. */
export const TIME_ENTRY_COPY = {
  /** The office's name of the manual entry action and dialog; an employee's is „Zeit nachtragen“. */
  manualEntry: 'Manuelle Eintragung',
  /** The manual entry action and dialog for every role. */
  manualEntryAnyRole: /^(Manuelle Eintragung|Zeit nachtragen)$/,
  date: SHARED_COPY.field.date,
  overlap: /überschneidet|Überlappung/i,
  submittedForApproval: 'Antrag wurde zur Genehmigung eingereicht.',
  createdOrSubmitted: /Antrag wurde zur Genehmigung eingereicht\.|Eintrag erfolgreich erstellt!/,
  approvalsTab: /Anträge/,
  /** A pending manual submission in the overview's „Vorgemerkte Zeit“. */
  pendingSubmission: /Nachtr(ag|äge)/,
  provisionalTime: 'Vorgemerkte Zeit',
  historyTab: 'Verlauf',
  entriesFound: /Einträge? gefunden/,
  noEntriesFound: 'Keine Einträge gefunden',
  allMembers: 'Alle Mitarbeiter',
  allStatuses: 'Alle',
  from: SHARED_COPY.field.rangeStart,
  to: SHARED_COPY.field.rangeEnd,
  refreshEntries: 'Einträge aktualisieren',
  approveEntry: 'Genehmigen - Eintrag bleibt erhalten',
  approveAll: 'Alle genehmigen',
  approveAllConfirmation: 'Alle Zeiteinträge genehmigen?',
  entryApproved: 'Der Zeiteintrag wurde genehmigt.',
} as const;

/** The status labels of a time entry in the history table and its filter. */
export const TIME_ENTRY_STATUS_TEXT = {
  pending: 'Ausstehend',
  approved: 'Genehmigt',
} as const;

/** Copy of the organization's time tracking rules under /einstellungen/zeiterfassung. */
export const TIME_SETTINGS_COPY = {
  breakMode: 'Art der Pausenbuchung',
  automaticBreak: 'Pause automatisch abziehen',
  automaticThreshold: 'Automatische Schwelle (Minuten)',
  automaticDuration: 'Automatische Pausendauer (Minuten)',
  save: 'Zeiterfassung speichern',
  saved: 'Die Regeln für die Zeiterfassung wurden gespeichert.',
  readOnly: 'Du kannst diese Regeln einsehen, aber nur der Admin kann sie ändern.',
} as const;

/** Time tracking: the hero and summary copy of /zeiterfassung. */
export const TIME_PAGE_TEXT = {
  notClockedIn: 'Du bist nicht eingestempelt.',
  working: 'Du arbeitest gerade.',
  onBreak: 'Du machst gerade Pause.',
  workTime: 'Arbeitszeit',
  breakTime: 'Pause',
  overtimeToday: 'Überstunden heute',
  clockedInElsewhere: 'Bereits in anderer Organisation eingestempelt',
} as const;

/** The accessible name and title of a daily time summary bar. */
export const DAILY_TIME_SUMMARY_NAME = /Anwesenheit.*Arbeitszeit.*Pause.*Überstunden/;

/** Every daily time summary bar of the week view. */
export function dailyTimeSummaries(page: Page): Locator {
  return page.getByRole('img', { name: DAILY_TIME_SUMMARY_NAME });
}

/** The first summary bar of the week view, the subject of a seven-day assertion. */
export function firstDailyTimeSummary(page: Page): Locator {
  return dailyTimeSummaries(page).first();
}

/**
 * The manual entry action of the page header beside the title „Zeiterfassung“:
 * „Manuelle Eintragung“ for the office, „Zeit nachtragen“ for an employee.
 */
export function manualEntryHeaderButton(page: Page): Locator {
  return pageHeader(page)
    .filter({ has: page.getByRole('heading', { level: 1, name: TIME_AREA_HEADER.title }) })
    .getByRole('button', { name: TIME_ENTRY_COPY.manualEntryAnyRole });
}

/** The open manual entry dialog, named by its title for the role. */
export function manualEntryDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: TIME_ENTRY_COPY.manualEntryAnyRole });
}

/** Types the date, the clock-in and the clock-out time of an open manual entry dialog. */
async function fillManualEntryInterval(
  dialog: Locator,
  interval: { dateDigits: string; clockInDigits: string; clockOutDigits: string },
): Promise<void> {
  await typeIntoDatePicker(dialog, TIME_ENTRY_COPY.date, interval.dateDigits);
  await fillManualEntryTimes(dialog, interval);
}

/** The member picker of a manual entry form, which only managers see. */
export function manualEntryMemberPicker(dialog: Locator): Locator {
  return dialog.locator('#manual-entry-member');
}

/** Types the clock-in and the clock-out time (HHMM digits) of an open manual entry form. */
export async function fillManualEntryTimes(
  dialog: Locator,
  times: { clockInDigits: string; clockOutDigits: string },
): Promise<void> {
  await typeIntoTimeInput(dialog, 'clockInTime', times.clockInDigits);
  await typeIntoTimeInput(dialog, 'clockOutTime', times.clockOutDigits);
}

export async function createOwnManualTimeEntry(
  page: Page,
  options: {
    memberName?: string;
    dateDigits: string;
    clockInDigits: string;
    clockOutDigits: string;
  },
): Promise<void> {
  await page.goto('/zeiterfassung');
  await manualEntryHeaderButton(page).click();
  const dialog = manualEntryDialog(page);
  if (options.memberName) {
    await selectFromSearchable(page, manualEntryMemberPicker(dialog), options.memberName);
  }
  await fillManualEntryInterval(dialog, options);
  await dialog.getByRole('button', { name: SHARED_COPY.action.save, exact: true }).click();
  // Close-then-banner: the dialog closes immediately and the global banner
  // confirms the save (M5).
  await expect(page.getByText(TIME_ENTRY_COPY.createdOrSubmitted)).toBeVisible();
  await expect(dialog).toHaveCount(0);
}

/** The overview's „Vorgemerkte Zeit“: pending corrections and manual submissions in sum. */
export function provisionalTimeSummary(page: Page): Locator {
  return page
    .getByRole('main')
    .locator('div')
    .filter({ has: page.getByText(TIME_ENTRY_COPY.provisionalTime) })
    .last();
}

/** The history tab of /zeiterfassung. */
export function timeHistoryTab(page: Page): Locator {
  return page.getByRole('tab', { name: TIME_ENTRY_COPY.historyTab });
}

/** The history tab's panel. */
export function timeHistoryPanel(page: Page): Locator {
  return page.getByRole('tabpanel', { name: TIME_ENTRY_COPY.historyTab });
}

/** Opens the desktop filter showing the expected value. */
async function openHistoryFilter(history: Locator, label: string, showing: string | RegExp) {
  await history
    .getByRole('button', { name: new RegExp(`^${label}: `) })
    .filter({ hasText: showing })
    .click();
  return history.page().getByRole('dialog', { name: label, exact: true });
}

export async function selectTimeHistoryMember(
  history: Locator,
  showing: string | RegExp,
  name: string,
): Promise<void> {
  const panel = await openHistoryFilter(history, 'Mitarbeiter', showing);
  await selectFromSearchable(history.page(), panel.getByRole('combobox'), name);
  await dismissDialog(panel);
}

/** Sets the status filter of the history. */
export async function selectTimeHistoryStatus(
  history: Locator,
  showing: string,
  status: keyof typeof TIME_ENTRY_STATUS_TEXT,
): Promise<void> {
  const panel = await openHistoryFilter(history, 'Status', showing);
  await panel.getByRole('combobox').click();
  await history.page().getByRole('option', { name: TIME_ENTRY_STATUS_TEXT[status], exact: true }).click();
  await dismissDialog(panel);
}

/** Sets the history's date range to one day. */
export async function setTimeHistoryDay(history: Locator, dateDigits: string): Promise<void> {
  await typeIntoDatePicker(history, TIME_ENTRY_COPY.from, dateDigits);
  await typeIntoDatePicker(history, TIME_ENTRY_COPY.to, dateDigits);
}

/** Reloads the history with the current filters. */
export function refreshTimeHistoryButton(history: Locator): Locator {
  return history.getByRole('button', { name: TIME_ENTRY_COPY.refreshEntries });
}

/** The rows of the history table. */
export function timeHistoryRows(history: Locator): Locator {
  return confirmed(history.locator('tbody tr'));
}

/** The approvals panel of /zeiterfassung; it marks itself `data-loaded` once its read landed. */
export function pendingApprovalsPanel(page: Page): Locator {
  return page.getByRole('main').getByTestId('pending-approvals-panel');
}

/** The approvals tab of /zeiterfassung („Anträge“ with its count). */
export function timeApprovalsTab(page: Page): Locator {
  return page.getByRole('tab', { name: TIME_ENTRY_COPY.approvalsTab });
}

export async function openTimeApprovals(page: Page): Promise<void> {
  await page.goto('/zeiterfassung?tab=approvals');
  await expect(timeApprovalsTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(pendingApprovalsPanel(page)).toHaveAttribute('data-loaded', 'true');
}

/** The approvals panel's „Alle genehmigen“ action; it shows with more than one pending submission. */
export function approveAllTimeEntriesButton(page: Page): Locator {
  return pendingApprovalsPanel(page).getByRole('button', { name: TIME_ENTRY_COPY.approveAll, exact: true });
}

/** The confirmation that „Alle genehmigen“ opens. */
export function approveAllTimeEntriesConfirmation(page: Page): Locator {
  return page.getByRole('alertdialog', { name: TIME_ENTRY_COPY.approveAllConfirmation, exact: true });
}

/** „Zurückziehen“ on any of the viewer's own pending submissions in the Verlauf. */
export function withdrawOwnSubmissionButtons(page: Page): Locator {
  return timeHistoryPanel(page).getByRole('button', { name: /^Nachtrag vom .* zurückziehen \(/ });
}

/** The confirmation that „Zurückziehen“ on a pending submission opens. */
export function withdrawSubmissionConfirmation(page: Page): Locator {
  return page.getByRole('alertdialog', { name: 'Nachtrag zurückziehen?', exact: true });
}

function pendingTimeApprovalCard(page: Page, userId: string): Locator {
  return confirmed(page.locator(`[data-testid^="pending-session-"][data-user-id="${userId}"]`));
}

export async function expectPendingTimeApprovalVisible(page: Page, userId: string): Promise<void> {
  await expect(pendingTimeApprovalCard(page, userId)).toBeVisible();
}

export async function approvePendingTimeEntry(
  page: Page,
  userId: string,
  visibleText?: string | RegExp,
): Promise<void> {
  const cards = pendingTimeApprovalCard(page, userId);
  const card = visibleText ? cards.filter({ hasText: visibleText }) : cards;
  await expect(card).toHaveCount(1);
  // The card leaves with the click, before the server answers. The banner is
  // the confirmation, and a fresh read of the approvals proves the decision
  // persisted.
  await expectBannerAfter(page, TIME_ENTRY_COPY.entryApproved, () =>
    card.getByTitle(TIME_ENTRY_COPY.approveEntry).click(),
  );
  await openTimeApprovals(page);
  await expect(card).toHaveCount(0);
}

/** The break mode select of the time tracking rules. */
export function breakModeSelect(page: Page): Locator {
  return page.getByLabel(TIME_SETTINGS_COPY.breakMode);
}

/** Switches the rules to an automatic break and saves them. */
export async function saveAutomaticBreakRule(
  page: Page,
  rule: { thresholdMinutes: number; durationMinutes: number },
): Promise<void> {
  await breakModeSelect(page).click();
  await page.getByRole('option', { name: TIME_SETTINGS_COPY.automaticBreak }).click();
  // The minute fields dropped type="number" (M4 canon migration): textbox
  // role with inputMode="numeric", zod keeps the bounds.
  await page
    .getByRole('textbox', { name: TIME_SETTINGS_COPY.automaticThreshold })
    .fill(String(rule.thresholdMinutes));
  await page
    .getByRole('textbox', { name: TIME_SETTINGS_COPY.automaticDuration })
    .fill(String(rule.durationMinutes));
  await page.getByRole('button', { name: TIME_SETTINGS_COPY.save }).click();
}
