// The project page: its jobs, dialogs and schedule.
import { expect, type Locator, type Page } from '@playwright/test';
import { confirmed, SHARED_COPY } from './shared';
import { jobDetailTrigger } from './work-detail';
import { fillJobNumber, jobFormField, workCreateSubmit } from './work-creation';

const PROJECT_COPY = {
  addJobsTitle: 'Aufträge zum Projekt hinzufügen',
  jobPicker: 'Aufträge zuweisen',
  /** The picker's summary once it holds a selection (job-multi-select.tsx). */
  selectedJobs: { one: 'Auftrag', many: 'Aufträge' },
  deleteProject: 'Projekt löschen',
  scheduleIndicator: /Im Zeitplan|Leicht verzögert|Stark verzögert/,
} as const;

/** The project's dialog that adds existing jobs to it. */
export function projectJobAssignmentDialog(page: Page): Locator {
  return page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: PROJECT_COPY.addJobsTitle }),
  });
}

export function projectJobPicker(dialog: Locator): Locator {
  return dialog.getByRole('combobox').filter({ hasText: PROJECT_COPY.jobPicker });
}

/** The job picker once its summary names the selection („1 Auftrag“, „2 Aufträge“). */
export function projectJobPickerWithSelection(dialog: Locator, count: number): Locator {
  const noun = count === 1 ? PROJECT_COPY.selectedJobs.one : PROJECT_COPY.selectedJobs.many;
  return dialog.getByRole('combobox').filter({ hasText: `${count} ${noun}` });
}

/** The visible schedule indicators of a project (on time, slightly or strongly delayed). */
export function projectScheduleIndicators(page: Page): Locator {
  return page.getByTitle(PROJECT_COPY.scheduleIndicator).filter({ visible: true });
}

export async function projectDeleteAction(page: Page): Promise<Locator> {
  await jobDetailTrigger(page, 'delete').click();
  return page.getByRole('menuitem', { name: PROJECT_COPY.deleteProject });
}

/** Project detail copy of its header actions and the dialogs they open. */
const PROJECT_DIALOG_COPY = {
  addJob: 'Auftrag hinzufügen',
  createJobTitle: 'Neuen Auftrag erstellen',
  editTitle: 'Projekt bearbeiten',
  deleteTitle: 'Projekt löschen?',
} as const;

/** A project's first step or the jobs section creates a job inside it. */
export function projectAddJobButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: PROJECT_DIALOG_COPY.addJob, exact: true });
}

export function projectCreateJobDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: PROJECT_DIALOG_COPY.createJobTitle, exact: true });
}

export function projectEditDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: PROJECT_DIALOG_COPY.editTitle, exact: true });
}

/** The row of one of the project's jobs, which opens the job. */
export function projectJobRow(page: Page, jobNumber: string): Locator {
  return confirmed(page.getByRole('main').getByRole('link').filter({ hasText: jobNumber }));
}

/** The delete confirmation of a project, opened from the detail header or the list's row menu. */
export function projectDeleteConfirmation(page: Page): Locator {
  return page.getByRole('alertdialog', { name: PROJECT_DIALOG_COPY.deleteTitle, exact: true });
}

/** The „Zuweisen“ action of the project's job card, which adds existing jobs to the project. */
export function projectAssignJobsButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: SHARED_COPY.assignment.assign, exact: true });
}

/**
 * Creates a job from its project's page. A cancelled or finished project takes a new job only here: the
 * job form's project field does not offer it.
 */
export async function createJobOnProjectPage(
  page: Page,
  options: { projectNumber: string; jobNumber: string; title: string },
): Promise<void> {
  await page.goto(`/auftraege/projekt/${options.projectNumber}`);
  await projectAddJobButton(page).click();
  const dialog = projectCreateJobDialog(page);
  await fillJobNumber(jobFormField(dialog, 'number'), options.jobNumber);
  await jobFormField(dialog, 'title').fill(options.title);
  await workCreateSubmit(dialog, 'job').click();
  // This dialog closes only after the save.
  await expect(dialog).toHaveCount(0);
  const name = `${options.jobNumber} · ${options.title}`;
  await expect(page.getByRole('main').getByRole('link').filter({ hasText: name })).toBeVisible();
}
