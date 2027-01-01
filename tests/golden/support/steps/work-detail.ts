// The job page: facts, planned date, edit dialog and relations.
import { expect, type Locator, type Page } from '@playwright/test';
import {
  confirmed,
  detailsRegion,
  metadataField,
  pageHeader,
  SHARED_COPY,
  typeIntoDatePicker,
} from './shared';

/** Later-slice modules that the work page of this phase never names. */
export const WORK_PAGE_LATER_SLICE_TERMS = ['Arbeitspack', 'Geräteakte', 'Rechnung erstellen'] as const;

// fields and the manager's checklist editor.

const JOB_DETAIL_COPY = {
  menu: { edit: SHARED_COPY.action.edit, delete: 'Auftrag löschen' },
  editDialog: 'Auftrag bearbeiten',
  plannedDate: {
    edit: 'Geplantes Datum bearbeiten',
    clear: 'Leeren',
    confirmRemoval: 'Datum entfernen',
    removalTitle: 'Datum entfernen?',
    date: SHARED_COPY.field.date,
  },
  field: { completionDate: 'Abschlussdatum', plannedDate: 'Geplantes Datum' },
} as const;

/** A control of the planned-date row in the „Details“ card: its pencil, or the editor's clear and save buttons. */
export function plannedDateControl(page: Page, control: 'edit' | 'clear' | 'save'): Locator {
  const names = {
    edit: JOB_DETAIL_COPY.plannedDate.edit,
    clear: JOB_DETAIL_COPY.plannedDate.clear,
    save: SHARED_COPY.action.save,
  } as const;
  return jobDetailField(page, 'plannedDate').getByRole('button', { name: names[control], exact: true });
}

/** The confirmation that saving an emptied planned date asks before it removes the date. */
export function plannedDateRemovalConfirmation(page: Page): Locator {
  return page.getByRole('alertdialog', { name: JOB_DETAIL_COPY.plannedDate.removalTitle, exact: true });
}

function directJobEdit(page: Page) {
  return (page.viewportSize()?.width ?? 0) >= 768;
}

/** The trigger that takes focus when the job dialog closes. */
export function jobDetailTrigger(page: Page, item: keyof typeof JOB_DETAIL_COPY.menu) {
  const name = item === 'edit' && directJobEdit(page) ? JOB_DETAIL_COPY.menu.edit : 'Weitere Aktionen';
  return pageHeader(page).getByRole('button', { name, exact: true });
}

export async function jobDetailAction(page: Page, item: keyof typeof JOB_DETAIL_COPY.menu): Promise<Locator> {
  const trigger = jobDetailTrigger(page, item);
  if (item === 'edit' && directJobEdit(page)) return trigger;
  await trigger.click();
  return page.getByRole('menuitem', { name: JOB_DETAIL_COPY.menu[item], exact: true });
}

/** The job edit dialog, named by its heading. */
export function jobEditDialog(page: Page): Locator {
  return page.getByRole('dialog').filter({
    has: jobEditDialogTitle(page),
  });
}

/** Fields of the job and project edit dialogs, by their DOM id. */
const WORK_EDIT_FIELD_IDS = {
  jobTitle: 'edit-job-title',
  jobSite: 'edit-job-site',
  jobContact: 'edit-job-contact',
  projectClient: 'edit-project-client',
} as const;

/** A field of an open job or project edit dialog. */
export function workEditField(dialog: Locator, field: keyof typeof WORK_EDIT_FIELD_IDS): Locator {
  return dialog.locator(`#${WORK_EDIT_FIELD_IDS[field]}`);
}

/** The edit dialog's title; clicking it closes an open picker popover inside the dialog. */
export function jobEditDialogTitle(scope: Page | Locator): Locator {
  return scope.getByRole('heading', { name: JOB_DETAIL_COPY.editDialog });
}

export async function openJobEditDialog(page: Page): Promise<Locator> {
  const edit = await jobDetailAction(page, 'edit');
  await edit.click();
  return jobEditDialog(page);
}

/** Job detail copy of the edit dialog's date picker, the delete confirmation and the relation cards. */
const JOB_DIALOG_COPY = {
  deleteTitle: 'Auftrag löschen?',
  noCustomer: 'Kein Kunde zugewiesen',
  relationDialog: { customer: 'Kunde zum Auftrag hinzufügen', project: 'Projekt zum Auftrag hinzufügen' },
} as const;

type JobRelation = keyof typeof JOB_DIALOG_COPY.relationDialog;

/** The edit dialog's submit. */
export function jobEditSave(dialog: Locator): Locator {
  return dialog.getByRole('button', { name: SHARED_COPY.action.save, exact: true });
}

/**
 * Empties the edit dialog's planned date: the segmented picker has no keyboard
 * path to an empty value, so the chosen day is deselected in its calendar.
 */
export async function clearPlannedDateInJobEditDialog(dialog: Locator): Promise<void> {
  const picker = dialog.getByRole('group', { name: JOB_DETAIL_COPY.field.plannedDate, exact: true });
  await picker.getByRole('button').click();
  await dialog.page().getByRole('gridcell', { selected: true }).getByRole('button').click();
  // An empty segmented date shows its placeholders („––.––.––––“), no digit.
  await expect(picker).not.toContainText(/\d/);
}

/** The job detail's header title. */
export function jobPageHeading(page: Page, title: string): Locator {
  return page.getByRole('heading', { level: 1, name: title, exact: true });
}

/** The delete confirmation of a job, opened from the detail header or the list's row menu. */
export function jobDeleteConfirmation(page: Page): Locator {
  return page.getByRole('alertdialog', { name: JOB_DIALOG_COPY.deleteTitle, exact: true });
}

/** The empty customer or project card of a job, which opens the dialog that links one. */
export function jobRelationEmptyCard(page: Page, relation: JobRelation): Locator {
  const name = relation === 'customer' ? JOB_DIALOG_COPY.noCustomer : WORK_DETAIL_TEXT.noProject;
  return confirmed(page.getByRole('main').getByRole('button', { name, exact: true }));
}

/** The dialog that links a customer or a project to the job. */
export function jobRelationDialog(page: Page, relation: JobRelation): Locator {
  return page.getByRole('dialog', { name: JOB_DIALOG_COPY.relationDialog[relation], exact: true });
}

/** The site picker's „Einsatzort anlegen“ for a customer without a work site, inside a work form. */
export function createSiteButton(form: Locator): Locator {
  return form.getByRole('button', { name: 'Einsatzort anlegen', exact: true });
}

/** The dialog that creates a customer's first work site from inside a work form. */
export function createSiteDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Einsatzort anlegen', exact: true });
}

/** One field row of the job's „Details“ card, named by its label. */
export function jobDetailField(page: Page, field: keyof typeof JOB_DETAIL_COPY.field): Locator {
  const region = detailsRegion(page.getByRole('main'));
  const label = JOB_DETAIL_COPY.field[field];
  const fact = confirmed(region.locator('dl > div')).filter({
    has: page.getByRole('term').filter({ hasText: new RegExp(`${label}$`) }),
  });
  return metadataField(region, label).or(fact);
}

/** Removes the planned date through the Details editor and confirms the removal. */
export async function clearPlannedDateOnJobPage(page: Page): Promise<void> {
  await page.getByRole('button', { name: JOB_DETAIL_COPY.plannedDate.edit }).click();
  await page.getByRole('button', { name: JOB_DETAIL_COPY.plannedDate.clear }).click();
  await page.getByRole('button', { name: SHARED_COPY.action.save, exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: JOB_DETAIL_COPY.plannedDate.confirmRemoval })
    .click();
}

/** Types a planned date (ddmmyyyy digits) into the Details editor and saves. */
export async function setPlannedDateOnJobPage(page: Page, dateDigits: string): Promise<void> {
  await page.getByRole('button', { name: JOB_DETAIL_COPY.plannedDate.edit }).click();
  await typeIntoDatePicker(page.getByRole('main'), JOB_DETAIL_COPY.plannedDate.date, dateDigits);
  await page.getByRole('button', { name: SHARED_COPY.action.save, exact: true }).click();
}

/** Texts of the job and project detail that specs assert. */
export const WORK_DETAIL_TEXT = {
  noProject: 'Keinem Projekt zugeordnet',
  projectHasNoJobs: 'Noch keine Aufträge in diesem Projekt.',
} as const;

export async function removeJobAssignment(
  page: Page,
  jobNumber: string,
  employeeName: string,
): Promise<void> {
  await page.goto(`/auftraege/${encodeURIComponent(jobNumber)}`);
  await page
    .getByRole('button', {
      name: `Zuweisung für ${employeeName} entfernen`,
    })
    .click();
  await expect(
    page.getByRole('button', {
      name: `Zuweisung für ${employeeName} entfernen`,
    }),
  ).toHaveCount(0);
}
