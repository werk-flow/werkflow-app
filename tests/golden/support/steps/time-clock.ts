import { expect, type Locator, type Page } from '@playwright/test';
import { escapeRegExp } from './shared';
import { dialogWithHeading } from './time-area';

/** The clock every page carries: its dock, clocking in and clocking out. `time-activities.ts` holds what a running clock switches to. */

const CLOCK_COPY = {
  start: 'Zeiterfassung starten',
  openRunning: 'Laufende Zeiterfassung öffnen',
  runningSheet: 'Laufende Zeiterfassung',
  workOnJob: 'Arbeit an Auftrag …',
  startWork: 'Arbeit starten',
  clockIn: 'Einstempeln',
  endCapture: 'Erfassung beenden',
} as const;

/** The clock launcher while no clock runs. */
export function clockInLauncher(page: Page): Locator {
  return page.getByRole('button', { name: CLOCK_COPY.start, exact: true });
}

/** The clock dock, fixed at the bottom of every app page. */
export function clockDock(page: Page): Locator {
  return page.locator('[data-clock-fab]');
}

/** The clock dock's line that names the running activity, or that nobody is clocked in. */
export function clockStatus(page: Page): Locator {
  return clockDock(page).locator('[data-clock-status]');
}

/** The clock launcher while a clock runs. */
export function runningClockLauncher(page: Page): Locator {
  return page.getByRole('button', { name: CLOCK_COPY.openRunning, exact: true });
}

// The job picker is deliberately a FLAT LIST (search bar + always-visible
// radio rows), not a SearchableSelect — see components/job-picker-modal.tsx.
// A row's accessible name is its full text (title + number/client/project
// line), so match by substring, never exact.
export async function selectJobInPicker(
  dialog: ReturnType<Page['getByRole']>,
  jobTitle: string,
): Promise<void> {
  await dialog
    .getByRole('radio', { name: new RegExp(escapeRegExp(jobTitle)) })
    .first()
    .click();
}

// The clock button opens a sheet of next actions (pre-Wave-3 step 3); one tap
// per transition, the job picker for job choices, "Weitere Aktivitäten …" for
// the full activity dialog. These helpers are the one home per flow.
export function clockSheet(page: Page, running: boolean): Locator {
  return dialogWithHeading(page, running ? CLOCK_COPY.runningSheet : CLOCK_COPY.start);
}

export async function openRunningClockSheet(page: Page): Promise<Locator> {
  await runningClockLauncher(page).click();
  const sheet = clockSheet(page, true);
  await expect(sheet).toBeVisible();
  return sheet;
}

export async function clockInOnJob(page: Page, jobTitle?: string): Promise<void> {
  await page.goto('/dashboard');
  await clockInLauncher(page).click();
  const sheet = clockSheet(page, false);
  await expect(sheet).toBeVisible();

  if (jobTitle) {
    await sheet.getByRole('button', { name: CLOCK_COPY.workOnJob }).click();
    const picker = dialogWithHeading(page, CLOCK_COPY.clockIn);
    await selectJobInPicker(picker, jobTitle);
    await picker.getByRole('button', { name: CLOCK_COPY.clockIn, exact: true }).click();
  } else {
    await sheet.getByRole('button', { name: CLOCK_COPY.startWork, exact: true }).click();
  }

  await expect(sheet).toHaveCount(0);
  await expect(runningClockLauncher(page)).toBeVisible();
}

/** Taps „Erfassung beenden“ without waiting for its answer: a call that hangs keeps the sheet open. */
export async function tapClockOut(page: Page): Promise<void> {
  const sheet = await openRunningClockSheet(page);
  await sheet.getByRole('button', { name: CLOCK_COPY.endCapture }).click();
}

export async function clockOut(page: Page): Promise<void> {
  const sheet = await openRunningClockSheet(page);
  await sheet.getByRole('button', { name: CLOCK_COPY.endCapture }).click();
  await expect(clockInLauncher(page)).toBeVisible();
}

/** The heading of the sheet that the stopped clock opens. */
export function clockInSheetHeading(page: Page): Locator {
  return page.getByRole('heading', { name: CLOCK_COPY.start });
}

/** The stopped clock sheet's one-tap start without a job („Arbeit starten“). */
export function clockInConfirmationButton(page: Page): Locator {
  return clockSheet(page, false).getByRole('button', { name: CLOCK_COPY.startWork, exact: true });
}

/** The sheet of next actions that the stopped clock opens („Zeiterfassung starten“). */
export function clockStartSheet(page: Page): Locator {
  return page.getByRole('dialog', { name: CLOCK_COPY.start, exact: true });
}

/** The stopped clock sheet's action that opens the job picker („Arbeit an Auftrag …“). */
export function clockSheetJobAction(sheet: Locator): Locator {
  return sheet.getByRole('button', { name: CLOCK_COPY.workOnJob, exact: true });
}

/** The job picker in its clock-in mode („Einstempeln“). */
export function clockInJobPicker(page: Page): Locator {
  return page.getByRole('dialog', { name: CLOCK_COPY.clockIn, exact: true });
}
