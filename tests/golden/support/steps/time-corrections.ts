import { expect, type Locator, type Page } from '@playwright/test';
import {
  TIME_CORRECTION_STATUS_LABELS,
  type TimeCorrectionStatus,
} from '../../../../lib/time-corrections/types';
import { expectReadyWithin, TIME_CORRECTION_READY_MS } from '../live';
import { pressKey } from './interaction';
import {
  confirmed,
  selectFromSearchable,
  SHARED_COPY,
  typeIntoDatePicker,
  typeIntoDatePickerById,
  typeIntoTimeInput,
} from './shared';
import { dialogWithHeading } from './time-area';
import {
  TIME_ENTRY_COPY,
  manualEntryHeaderButton,
  manualEntryDialog,
  timeHistoryPanel,
} from './time-entries';

/** Corrections of recorded time (P1-22): added time, the review cards and the calendar's correction. */

/** Copy of the P1-22 correction dialog, its review cards and its banners. */
export const TIME_CORRECTION_COPY = {
  dialogTitle: 'Zeitkorrektur',
  addTime: 'Zeit nachtragen',
  correct: 'Korrigieren',
  person: 'Person für Zeitkorrektur',
  submittedForReview: 'Die Korrektur wurde zur Prüfung eingereicht.',
  applied: 'Die Zeit wurde korrigiert.',
  decisionSaved: 'Die Entscheidung wurde gespeichert.',
  before: 'Bisher wirksam',
  proposed: 'Vorgeschlagen',
  approve: 'Freigeben',
  askQuestion: 'Rückfrage',
  sendQuestion: 'Rückfrage stellen',
  comment: 'Kommentar',
  answer: 'Antwort',
  resubmit: 'Erneut einreichen',
  approveSelection: 'Auswahl freigeben',
  noEntryBefore: 'Kein Eintrag',
  withdraw: 'Zurückziehen',
  /** The timeline of added time, activity by activity. */
  timeline: 'Ablauf des Tages',
  endBeforeStart:
    'Das Ende liegt vor dem Beginn. Geht die Tätigkeit über Mitternacht, wähl „Endet am nächsten Tag“.',
} as const;

/** The banner after a batch review of corrections. */
export function correctionBatchReviewedText(count: number): string {
  return `${count} Anträge wurden gemeinsam bearbeitet.`;
}

/** The correction dialog, named by its title. */
export function timeCorrectionDialog(page: Page): Locator {
  return dialogWithHeading(page, TIME_CORRECTION_COPY.dialogTitle);
}

/**
 * The reason field of the correction dialog. It renders once the form options
 * have loaded, so it shows that the dialog is usable.
 */
export function timeCorrectionReasonField(dialog: Locator): Locator {
  return dialog.getByLabel(SHARED_COPY.field.reason);
}

/** The office's „Zeit nachtragen“ on the history, which opens an empty correction. */
export function addMissedTimeButton(page: Page): Locator {
  return timeHistoryPanel(page).getByRole('button', { name: TIME_CORRECTION_COPY.addTime });
}

/**
 * Opens an employee's „Zeit nachtragen“ in the page header and measures until
 * its form is usable; `observation` names the recorded readiness observation.
 */
export async function openOwnTimeDialog(page: Page, observation: string): Promise<Locator> {
  const dialog = manualEntryDialog(page);
  await expectReadyWithin(dialog.getByRole('button', { name: SHARED_COPY.action.save, exact: true }), {
    label: observation,
    targetMs: TIME_CORRECTION_READY_MS,
    trigger: () => manualEntryHeaderButton(page).click({ timeout: 10_000 }),
  });
  return dialog;
}

/**
 * The timeline of added time once the planned visits of its day have
 * answered; until then they may still replace its activities.
 */
async function settledTimeline(dialog: Locator): Promise<Locator> {
  const timeline = dialog.getByRole('region', { name: TIME_CORRECTION_COPY.timeline });
  await expect(timeline).toHaveAttribute('aria-busy', 'false', { timeout: 10_000 });
  return timeline;
}

/** Types the times (`HH:MM`) of the timeline's first activity. */
async function fillFirstTimelineActivity(
  dialog: Locator,
  times: { from: string; to: string },
): Promise<void> {
  const timeline = await settledTimeline(dialog);
  const bounded = { timeout: 5_000 };
  for (const [suffix, time] of [
    ['start', times.from],
    ['end', times.to],
  ] as const) {
    const id = await timeline
      .locator(`[id^="correction-timeline-"][id$="-${suffix}"]`)
      .first()
      .getAttribute('id');
    if (!id) throw new Error(`the first timeline activity has no ${suffix} time`);
    await typeIntoTimeInput(timeline, id, time.replace(':', ''), bounded);
  }
}

/** Picks the job of the timeline's first activity by its number. */
export async function selectFirstTimelineJob(page: Page, dialog: Locator, jobNumber: string): Promise<void> {
  const timeline = await settledTimeline(dialog);
  await selectFromSearchable(
    page,
    timeline.getByRole('combobox', { name: 'Auftrag der Tätigkeit 1' }),
    jobNumber,
  );
}

/**
 * Fills an employee's own time of an earlier day (Berlin `YYYY-MM-DD`,
 * `HH:MM`): the day asks for the reason, and its timeline goes in as a correction.
 */
export async function fillOwnPastTime(
  dialog: Locator,
  input: { date: string; from: string; to: string; reason: string },
): Promise<void> {
  await typeIntoDatePicker(dialog, TIME_ENTRY_COPY.date, input.date.split('-').reverse().join(''));
  await fillFirstTimelineActivity(dialog, input);
  await dialog.getByLabel(SHARED_COPY.field.reason).fill(input.reason, { timeout: 5_000 });
}

/** Fills an open missed-time correction; a person is chosen only for someone else's time. */
export async function fillMissedTime(
  page: Page,
  dialog: Locator,
  input: { date: string; from: string; to: string; reason: string; personName?: string },
): Promise<void> {
  const bounded = { timeout: 5_000 };
  if (input.personName) {
    await selectFromSearchable(
      page,
      dialog.getByRole('combobox', { name: TIME_CORRECTION_COPY.person }),
      input.personName,
    );
  }
  await typeIntoDatePickerById(dialog, 'time-correction-date', input.date, bounded);
  await fillFirstTimelineActivity(dialog, input);
  await dialog.getByLabel(SHARED_COPY.field.reason).fill(input.reason, bounded);
}

/** The save button of the correction dialog; it submits the dialog's form by its form attribute. */
export function timeCorrectionSaveButton(dialog: Locator): Locator {
  return dialog.getByRole('button', { name: SHARED_COPY.action.save, exact: true });
}

/** A correction's card on the history or the approvals, by request id. */
export function timeCorrectionCard(page: Page, requestId: string): Locator {
  return confirmed(page.getByRole('main').getByTestId(`time-correction-${requestId}`));
}

/** Proves no copy of the correction's card exists in the DOM. */
export async function expectNoTimeCorrectionCard(page: Page, requestId: string): Promise<void> {
  await expect(page.getByTestId(`time-correction-${requestId}`)).toHaveCount(0);
}

/** The status badge of a correction card. */
export function timeCorrectionStatus(card: Locator, status: TimeCorrectionStatus): Locator {
  return card.getByText(TIME_CORRECTION_STATUS_LABELS[status], { exact: true });
}

/** Approves one correction from its card. */
export function approveCorrectionButton(card: Locator): Locator {
  return card.getByRole('button', { name: TIME_CORRECTION_COPY.approve });
}

/** The employee's withdraw button on one of their submitted corrections. */
export function withdrawCorrectionButton(card: Locator): Locator {
  return card.getByRole('button', { name: TIME_CORRECTION_COPY.withdraw, exact: true });
}

/** Asks the employee a question about one correction. */
export async function askCorrectionQuestion(card: Locator, comment: string): Promise<void> {
  await card.getByRole('button', { name: TIME_CORRECTION_COPY.askQuestion }).click();
  const dialog = dialogWithHeading(card.page(), TIME_CORRECTION_COPY.sendQuestion);
  await dialog.getByLabel(TIME_CORRECTION_COPY.comment).fill(comment);
  await dialog.getByRole('button', { name: TIME_CORRECTION_COPY.sendQuestion }).click();
}

/** Answers a question about one correction and resubmits it. */
export async function answerCorrectionQuestion(card: Locator, answer: string): Promise<void> {
  await card.getByLabel(TIME_CORRECTION_COPY.answer).fill(answer);
  await card.getByRole('button', { name: TIME_CORRECTION_COPY.resubmit }).click();
}

/** Approves every selected correction at once. */
export function approveSelectedCorrectionsButton(page: Page): Locator {
  return page.getByRole('button', { name: TIME_CORRECTION_COPY.approveSelection });
}

const CALENDAR_CORRECTION_COPY = {
  correctWorkTime: 'Arbeitszeit korrigieren',
  submitCorrection: 'Korrektur einreichen',
} as const;

/**
 * Types a time into a segmented time group (hours, then minutes). Each key goes
 * into the group through pressKey, which settles the dialog first.
 */
export async function typeIntoTimeGroup(dialog: Locator, group: Locator, digits: string): Promise<void> {
  if (!/^\d{4}$/.test(digits)) throw new Error('typeIntoTimeGroup requires exactly four HHMM digits');
  await group.focus();
  await pressKey(dialog, 'ArrowLeft', { into: group });
  await pressKey(dialog, 'Delete', { into: group });
  await group.pressSequentially(digits.slice(0, 2), { delay: 50 });
  await pressKey(dialog, 'ArrowRight', { into: group });
  await pressKey(dialog, 'Delete', { into: group });
  await group.pressSequentially(digits.slice(2), { delay: 50 });
}

/** The correction dialog that a calendar move or resize opens. */
export function calendarTimeCorrectionDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: CALENDAR_CORRECTION_COPY.correctWorkTime });
}

/** Gives the calendar correction its reason and submits it. */
export async function submitCalendarTimeCorrection(dialog: Locator, reason: string): Promise<void> {
  await dialog.getByLabel(SHARED_COPY.field.reason).fill(reason);
  await dialog.getByRole('button', { name: CALENDAR_CORRECTION_COPY.submitCorrection }).click();
}
