// Creating jobs and projects, and the form fields both share.
import { expect, type Locator, type Page } from '@playwright/test';
import { getJobCountByNumber } from '../db/work';
import {
  assignDespiteQualificationWarning,
  customerPicker,
  customerPickerSearch,
  employeeAssignmentPicker,
  employeeAssignmentSearch,
  pendingRow,
  confirmPlanningWarning,
  planningWarningDialog,
  selectFromSearchable,
  SHARED_COPY,
  typeIntoDatePicker,
  visibleText,
} from './shared';

/** The expand button of a project row. */
export function expandProjectButton(row: Locator): Locator {
  return row.getByRole('button', { name: 'Projekt aufklappen' });
}

export const WORK_CREATE_COPY = {
  relationUnavailable: 'Nicht verfügbar',
  teamPending: 'Das Team wird übernommen.',
  title: /^(Auftrag|Projekt) anlegen$/,
  submit: { job: 'Auftrag anlegen', project: 'Projekt anlegen' },
  tab: { job: 'Auftrag', project: 'Projekt' },
  jobNumber: 'Auftragsnummer *',
  plannedDate: SHARED_COPY.field.date,
  noProject: 'Kein Projekt',
  templatePicker: 'Arbeitsvorlage (optional)',
} as const;

type WorkCreateTab = keyof typeof WORK_CREATE_COPY.tab;

/** The Aufträge list's trigger of the job-or-project creation dialog. */
export function workCreateButton(page: Page): Locator {
  return page
    .getByRole('main')
    .locator('[data-pattern-region="primary"]')
    .getByRole('button', { name: WORK_CREATE_COPY.tab.job, exact: true });
}

export function workCreateHeading(scope: Page | Locator): Locator {
  return scope.getByRole('heading', { name: WORK_CREATE_COPY.title, exact: true });
}

export function workCreateDialog(page: Page): Locator {
  return page.getByRole('dialog').filter({ has: workCreateHeading(page) });
}

export function workCreateTab(scope: Page | Locator, tab: WorkCreateTab): Locator {
  return scope.getByRole('tab', { name: WORK_CREATE_COPY.tab[tab], exact: true });
}

/**
 * Opens the job dialog's employee picker on /auftraege and returns its search
 * field: the picker that a personnel record without login must never reach.
 */
export async function openJobEmployeePickerSearch(page: Page): Promise<Locator> {
  await page.goto('/auftraege');
  await workCreateButton(page).click();
  await workCreateTab(page, 'job').click();
  await employeeAssignmentPicker(page).click();
  return employeeAssignmentSearch(page);
}

/** The submit of the active form also works inside the calendar and job-only dialogs. */
export function workCreateSubmit(scope: Page | Locator, tab: WorkCreateTab): Locator {
  return scope.getByRole('button', { name: WORK_CREATE_COPY.submit[tab], exact: true });
}

export function workCreateJobNumberField(dialog: Locator): Locator {
  return dialog.getByLabel(WORK_CREATE_COPY.jobNumber);
}

/** Types the planned date (ddmmyyyy digits) into the creation dialog's date picker. */
export async function typeWorkCreatePlannedDate(dialog: Locator, digits: string): Promise<void> {
  await typeIntoDatePicker(dialog, WORK_CREATE_COPY.plannedDate, digits);
}

/** The optional work template picker of a creation form. */
export function workTemplatePicker(scope: Locator): Locator {
  return scope.getByLabel(WORK_CREATE_COPY.templatePicker);
}

/** The work template select of a job or a project form, by its element id. */
export function workTemplateSelect(scope: Page | Locator, target: 'job' | 'project'): Locator {
  return scope.locator(`#work-template-${target}`);
}

/** The element ids of the job form, in the creation dialog, the calendar's job tab and the edit dialog. */
const JOB_FORM_FIELD_IDS = {
  number: 'job-number',
  title: 'job-title',
  description: 'job-description',
  duration: 'job-duration',
  location: 'job-location',
  project: 'job-project',
  site: 'job-site',
  contact: 'job-contact',
} as const;

export function projectSitePicker(dialog: Locator): Locator {
  return dialog.locator('#create-project-site');
}

/** One field of the job form, by its element id. */
export function jobFormField(scope: Page | Locator, field: keyof typeof JOB_FORM_FIELD_IDS): Locator {
  return scope.locator(`#${JOB_FORM_FIELD_IDS[field]}`);
}

/**
 * Types a job number once the form's suggested number has landed. A fill
 * before it can land between the fill's selection and its input, so the
 * saved number becomes the suggestion with the typed number appended.
 */
export async function fillJobNumber(field: Locator, jobNumber: string): Promise<void> {
  await expect(field).not.toHaveValue('');
  await field.fill(jobNumber);
}

/**
 * Answers the planning warning of a job create from the Aufträge list when
 * the server asks for a reason. The list closes its dialog before the server
 * answers, and a project child's pending row is not mounted while its project
 * is collapsed, so the create has ended when the warning shows or the job
 * exists. The audit world has no work schedules, so whether a dated job with
 * a person asks depends on the date's weekday.
 */
export async function confirmJobCreatePlanningIfAsked(
  page: Page,
  options: { orgId: string; jobNumber: string; reason: string },
): Promise<void> {
  const warning = planningWarningDialog(page);
  await expect
    .poll(
      async () =>
        (await warning.isVisible()) || (await getJobCountByNumber(options.orgId, options.jobNumber)) > 0,
      { message: 'the job create asks for a planning reason or saves the job' },
    )
    .toBe(true);
  if (await warning.isVisible()) await confirmPlanningWarning(page, options.reason);
}

export async function createJob(
  page: Page,
  options: {
    jobNumber: string;
    title: string;
    description?: string;
    assignEmployeeName?: string;
    // P1-01: pick the customer and its site/contact through the dialog.
    clientName?: string;
    projectNumber?: string;
    siteName?: string;
    contactName?: string;
    expectedInheritedSiteName?: string;
    expectedInheritedContactName?: string;
    qualificationOverrideReason?: string;
    /** The reason for the planning warning of a dated job with a person, when its weekday asks for one. */
    planningOverride?: { orgId: string; reason: string };
    plannedDateDigits?: string;
    workTemplateName?: string;
  },
): Promise<void> {
  if (options.plannedDateDigits && options.assignEmployeeName && !options.planningOverride) {
    // The save runs the calendar's capacity check on the job's visit; a pending row would hang on its warning.
    throw new Error(
      'createJob: a dated job with a person may ask for a planning reason; pass planningOverride',
    );
  }
  await page.goto('/auftraege');
  await workCreateButton(page).click();
  await expect(workCreateHeading(page)).toBeVisible();
  await workCreateTab(page, 'job').click();

  await fillJobNumber(jobFormField(page, 'number'), options.jobNumber);
  await jobFormField(page, 'title').fill(options.title);
  if (options.description) await jobFormField(page, 'description').fill(options.description);

  if (options.workTemplateName) {
    await expect(workTemplateSelect(page, 'job')).toBeVisible();
    await selectFromSearchable(page, workTemplateSelect(page, 'job'), options.workTemplateName);
  }

  if (options.plannedDateDigits) {
    await typeWorkCreatePlannedDate(page.getByRole('dialog'), options.plannedDateDigits);
  }

  if (options.clientName) {
    // The customer picker is a searchable combobox showing "Kein Kunde".
    await customerPicker(page).click();
    await customerPickerSearch(page).fill(options.clientName);
    await page
      .getByRole('listbox')
      .getByRole('option')
      .filter({ hasText: options.clientName })
      .first()
      .click();
  }

  if ((options.siteName || options.contactName) && !options.clientName) {
    throw new Error('createJob: siteName/contactName require clientName');
  }

  if (options.projectNumber) {
    await page.getByRole('combobox').filter({ hasText: WORK_CREATE_COPY.noProject }).click();
    await page
      .getByPlaceholder(SHARED_COPY.picker.searchProject)
      .filter({ visible: true })
      .fill(options.projectNumber);
    const projectOption = page
      .getByRole('listbox')
      .getByRole('option')
      .filter({ hasText: `${options.projectNumber} –` });
    await expect(projectOption).toHaveCount(1);
    await projectOption.click();
    if (options.expectedInheritedSiteName) {
      await expect(jobFormField(page, 'site')).toContainText(options.expectedInheritedSiteName);
    }
    if (options.expectedInheritedContactName) {
      await expect(jobFormField(page, 'contact')).toContainText(options.expectedInheritedContactName);
    }
  }

  if (options.siteName) {
    // The site picker appears once the customer's sites finished loading.
    await expect(jobFormField(page, 'site')).toBeEnabled();
    await selectFromSearchable(page, jobFormField(page, 'site'), options.siteName);
  }

  if (options.contactName) {
    await expect(jobFormField(page, 'contact')).toBeEnabled();
    await selectFromSearchable(page, jobFormField(page, 'contact'), options.contactName);
  }

  if (options.assignEmployeeName) {
    // The employee picker renders as a combobox showing its placeholder text.
    await employeeAssignmentPicker(page).click();
    await employeeAssignmentSearch(page).fill(options.assignEmployeeName);
    // Options render as buttons inside the picker's listbox.
    await page
      .getByRole('listbox')
      .getByRole('option')
      .filter({ hasText: options.assignEmployeeName })
      .first()
      .click();
    // Dismiss the picker by clicking elsewhere in the dialog; Escape would
    // close the whole creation dialog.
    await workCreateHeading(page).click();
    await expect(employeeAssignmentSearch(page)).toBeHidden();
  }

  await workCreateSubmit(page, 'job').click();
  const warningDialog = options.qualificationOverrideReason
    ? await assignDespiteQualificationWarning(page, options.qualificationOverrideReason)
    : null;
  if (options.planningOverride) {
    await confirmJobCreatePlanningIfAsked(page, {
      ...options.planningOverride,
      jobNumber: options.jobNumber,
    });
  }
  if (warningDialog) await expect(warningDialog).toHaveCount(0);
  // The dialog closes on success; the caller asserts the job row afterwards.
  await expect(workCreateHeading(page)).toBeHidden();

  // Phase 5 creation is optimistic: validation closes the dialog before the
  // server action settles. A child row is not mounted while its project is
  // collapsed, so expand the owning project before observing the pending
  // marker. Otherwise the absence check passes vacuously and a prefix match
  // on the project number can be mistaken for the confirmed child.
  if (options.projectNumber) {
    const projectNumber = visibleText(page, options.projectNumber, true);
    await expect(projectNumber).toBeVisible();
    const projectRow = projectNumber.locator('xpath=ancestor::tr[1]');
    const expandButton = expandProjectButton(projectRow);
    if (await expandButton.isVisible()) {
      await expandButton.click();
    }
  }

  // Do not let a following navigation abort the request. The mounted pending
  // marker clearing proves the action response landed; the exact visible job
  // number then proves the confirmed result replaced the draft.
  await expect(pendingRow(page, options.jobNumber)).toHaveCount(0);
  const confirmedJobNumber = visibleText(page, options.jobNumber, true);
  await expect(confirmedJobNumber).toBeVisible();
}

export async function createProject(
  page: Page,
  options: {
    projectNumber: string;
    title: string;
    clientName?: string;
    siteName?: string;
    contactName?: string;
    workTemplateName?: string;
  },
): Promise<void> {
  if ((options.siteName || options.contactName) && !options.clientName) {
    throw new Error('createProject: siteName/contactName require clientName');
  }
  await page.goto('/auftraege');
  await workCreateButton(page).click();
  const dialog = workCreateDialog(page);
  await workCreateTab(dialog, 'project').click();
  const projectNumberInput = dialog.locator('#create-project-number');
  await expect(projectNumberInput).not.toHaveValue('');
  await projectNumberInput.fill(options.projectNumber);
  await dialog.locator('#create-project-name').fill(options.title);
  if (options.workTemplateName) {
    await expect(workTemplateSelect(dialog, 'project')).toBeVisible();
    await selectFromSearchable(page, workTemplateSelect(dialog, 'project'), options.workTemplateName);
  }
  if (options.clientName) {
    await customerPicker(dialog).click();
    await customerPickerSearch(page).fill(options.clientName);
    await page
      .getByRole('listbox')
      .getByRole('option')
      .filter({ hasText: options.clientName })
      .first()
      .click();
  }
  if (options.siteName) {
    await expect(projectSitePicker(dialog)).toBeVisible();
    await selectFromSearchable(page, projectSitePicker(dialog), options.siteName);
  }
  if (options.contactName) {
    await expect(dialog.locator('#create-project-contact')).toBeVisible();
    await selectFromSearchable(page, dialog.locator('#create-project-contact'), options.contactName);
  }
  await workCreateSubmit(dialog, 'project').click();
  await expect(dialog).toHaveCount(0);
  await expect(pendingRow(page, options.projectNumber)).toHaveCount(0);
  await expect(visibleText(page, options.projectNumber)).toBeVisible();
}
