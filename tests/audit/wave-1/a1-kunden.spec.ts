import { expect, test } from '../support/fixtures';
import { removeRoute, waitForRouteIntercept } from '../support/network';
import { expectButtonTextContrast } from '../support/button-contrast';
import { getJobCountByNumber, getJobProjectNumber } from '../../golden/support/db/work';
import {
  CUSTOMER_TEXT,
  addCustomerButton,
  createCustomer,
  customerCountLabel,
  customerCountPattern,
  customerCreateDialog,
  customerCreateHeading,
  customerCreateSubmit,
  archiveInsteadOfDeleting,
  archivedCustomerNotice,
  customerActionsButton,
  customerArchiveInsteadDialog,
  customerDeleteMenuItem,
  showArchivedCustomers,
  customerFormField,
  customerTypeRadio,
  customerSearchField,
  inlineCustomerCreateButton,
  openCustomerDetail,
} from '../../golden/support/steps/customers';
import { createTeamViaManagement, teamShortcut } from '../../golden/support/steps/qualifications';
import { dismissDialog } from '../../golden/support/steps/interaction';
import { editMetadataTextField } from '../../golden/support/steps/personnel';
import {
  customerPicker,
  customerPickerSearch,
  detailActionsButton,
  detailsRegion,
  employeeAssignmentPicker,
  employeeAssignmentSearch,
  jobPickerSearch,
  selectFromSearchable,
  SHARED_COPY,
  testData,
  textInDom,
  typeIntoTimeInput,
  visibleMatchingText,
  visibleText,
} from '../../golden/support/steps/shared';
import {
  createJob,
  createProject,
  expandProjectButton,
  fillJobNumber,
  jobFormField,
  projectSitePicker,
  typeWorkCreatePlannedDate,
  WORK_CREATE_COPY,
  workCreateButton,
  workCreateDialog,
  workCreateHeading,
  workCreateJobNumberField,
  confirmJobCreatePlanningIfAsked,
  workCreateSubmit,
  workCreateTab,
  workTemplateSelect,
} from '../../golden/support/steps/work-creation';
import { createSiteButton, createSiteDialog, WORK_DETAIL_TEXT } from '../../golden/support/steps/work-detail';
import {
  confirmLifecycleReason,
  expectWorkTransitionSaved,
  lifecycleAction,
  lifecycleState,
  workTransitionReasonField,
  workTransitionSave,
} from '../../golden/support/steps/work-lifecycle';
import {
  projectDeleteMenuItem,
  projectJobAssignmentDialog,
  projectJobPicker,
  projectScheduleIndicators,
} from '../../golden/support/steps/work-projects';
import { createAndPublishWorkTemplate } from '../../golden/support/steps/work-templates';
import { ownedBerlinDateAtOffset } from '../../golden/support/date-ownership';
import { z } from '../../../lib/zod';
import { CLIENT_TYPE_LABELS, JOB_PRIORITY_LABELS, PROJECT_STATUS_LABELS } from '../../../lib/jobs/types';
import { formatDuration } from '../../../lib/time-tracking/helpers';
import { workTransitionActionLabel } from '../../../lib/work-lifecycle/types';
import { setJobStatus } from '../support/a1-steps';

test.describe('A1 Kunden und Auftragsdaten @AUDIT-W1-A1', () => {
  test('An empty job submission brings the whole title error above the dialog footer', async ({
    adminPage,
  }) => {
    await adminPage.setViewportSize({ width: 1280, height: 800 });
    await adminPage.goto('/auftraege');
    await workCreateButton(adminPage).click();
    const dialog = workCreateDialog(adminPage);
    await expect(jobFormField(dialog, 'number')).not.toHaveValue('');
    await workCreateSubmit(dialog, 'job').click();
    await expect(jobFormField(dialog, 'title')).toBeFocused();
    await expect(dialog.getByRole('alert')).toBeInViewport({ ratio: 1 });
  });

  test('A pending team keeps the job draft active and blocks submission until it settles', async ({
    adminPage,
    world,
  }) => {
    const team = testData`A1 Team ${world.runId}`;
    await createTeamViaManagement(adminPage, team);
    await adminPage.goto('/auftraege');
    await workCreateButton(adminPage).click();
    const dialog = workCreateDialog(adminPage);
    const submit = workCreateSubmit(dialog, 'job');
    const project = workCreateTab(dialog, 'project');
    const gate = Promise.withResolvers<void>();
    await adminPage.route('**/auftraege', async (route) => {
      if (route.request().headers()['next-action']) await gate.promise;
      await route.continue();
    });
    try {
      await teamShortcut(dialog, team).click();
      await expect(submit).toBeDisabled();
      await expect(submit).toHaveAccessibleDescription(WORK_CREATE_COPY.teamPending);
      await project.click();
      await expect(workCreateTab(dialog, 'job')).toHaveAttribute('aria-selected', 'true');
    } finally {
      gate.resolve();
    }
    await expect(submit).toBeEnabled();
    await project.click();
    await expect(project).toHaveAttribute('aria-selected', 'true');
  });

  test('A missing template version keeps its identity until the user changes it', async ({
    adminPage,
    world,
  }) => {
    const name = testData`Wartung ${world.runId}`;
    await createAndPublishWorkTemplate(adminPage, { name, targetType: 'job', firstItem: 'Druck prüfen' });
    await adminPage.goto('/auftraege');
    await workCreateButton(adminPage).click();
    const dialog = workCreateDialog(adminPage);
    const picker = workTemplateSelect(dialog, 'job');
    await selectFromSearchable(adminPage, picker, name);
    const project = workCreateTab(dialog, 'project');
    const job = workCreateTab(dialog, 'job');
    await project.click();
    await expect(workTemplateSelect(dialog, 'project')).toBeVisible();

    // Only the next list omits the selected version. The next remount can resolve the same ID again.
    await adminPage.route(
      '**/api/background-read?kind=published-work-templates*',
      (route) => route.fulfill({ json: { success: true, data: [] } }),
      { times: 1 },
    );
    await job.click();
    await expect(picker).toHaveText(WORK_CREATE_COPY.relationUnavailable);
    await expect(picker).toBeEnabled();
    await project.click();
    await job.click();
    await expect(picker).toHaveText(name);
  });

  test('A1-09/A1-11: Kundendaten inline und Kunde direkt im Arbeitsdialog', async ({ adminPage, world }) => {
    const customerName = `A1 Kunde ${world.runId}`;
    const renamedCustomerName = `A1 Kunde Neu ${world.runId}`;
    const customerEmail = `a1-kunde-${world.runId}@example.de`;
    const customerPhone = '+49 30 1234567';
    const customerAddress = testData`Werkstraße 42, 10115 Berlin`;
    const customerNotes = testData`Bevorzugt Termine am Vormittag`;
    await adminPage.goto('/kunden');
    const initialCount = Number((await customerCountLabel(adminPage).textContent())?.split(' ')[0]);
    await addCustomerButton(adminPage).click();
    const createCustomerDialog = customerCreateDialog(adminPage);
    await customerFormField(createCustomerDialog, 'name').fill(customerName);
    await customerTypeRadio(adminPage, 'gewerblich').check();
    await customerFormField(createCustomerDialog, 'email').fill(customerEmail);
    await customerFormField(createCustomerDialog, 'phone').fill(customerPhone);
    await customerFormField(createCustomerDialog, 'address').fill(customerAddress);
    await customerFormField(createCustomerDialog, 'notes').fill(customerNotes);
    await customerCreateSubmit(adminPage).click();
    await expect(customerCreateHeading(adminPage)).toBeHidden({
      timeout: 10_000,
    });
    // Documented delayed-refresh class (see the P1-02 golden-gate-log entry):
    // the post-create router.refresh() can arrive late under suite load. Give
    // it 15s, then reload once — the persisted count assertion stays strict.
    const nextCount = visibleMatchingText(adminPage, customerCountPattern(initialCount + 1));
    try {
      await expect(nextCount).toBeVisible();
    } catch {
      await adminPage.reload();
      await expect(nextCount).toBeVisible();
    }
    const customerRow = adminPage.getByRole('row').filter({ hasText: customerName });
    await expect(customerRow).toContainText(CLIENT_TYPE_LABELS.gewerblich);
    await expect(customerRow).toContainText(customerEmail);
    await expect(customerRow).toContainText(customerPhone);
    await customerSearchField(adminPage).fill(customerPhone);
    await expect(customerRow).toBeVisible();
    await customerSearchField(adminPage).fill('kein-a1-kunde');
    await expect(customerRow).toHaveCount(0);
    await customerSearchField(adminPage).fill('');
    await expect(customerRow).toBeVisible();
    // Typed search: each pause beyond the 250 ms debounce commits a URL and
    // remounts the keyed list. Keystrokes, the pending navigation and focus
    // must survive those commits (review finding, 2026-09-13).
    const customerSearch = customerSearchField(adminPage);
    await customerSearch.click();
    await customerSearch.pressSequentially('kein-a1-kunde', { delay: 300 });
    await expect(customerSearch).toHaveValue('kein-a1-kunde');
    await expect(customerSearch).toBeFocused();
    await expect(adminPage).toHaveURL(/[?&]q=kein-a1-kunde(&|$)/);
    await expect(customerRow).toHaveCount(0);
    await customerSearch.fill('');
    await expect(customerRow).toBeVisible();
    await openCustomerDetail(adminPage, customerName);
    await expect(visibleText(adminPage, customerAddress)).toBeVisible();
    await expect(visibleText(adminPage, customerNotes)).toBeVisible();
    await editMetadataTextField(adminPage, 'name', renamedCustomerName);
    await expect(visibleText(adminPage, renamedCustomerName)).toBeVisible();
    await adminPage.reload();
    await expect(visibleText(adminPage, renamedCustomerName)).toBeVisible();

    const inlineCustomer = `A1 Inlinekunde ${world.runId}`;
    await adminPage.goto('/auftraege');
    await workCreateButton(adminPage).click();
    await workCreateTab(adminPage, 'job').click();
    const createJobDialog = workCreateDialog(adminPage);
    await customerPicker(createJobDialog).click();
    // Load the existing page first. It cannot include the customer about to be created.
    await expect(adminPage.getByRole('option').filter({ hasText: renamedCustomerName })).toBeVisible();
    await inlineCustomerCreateButton(adminPage).click();
    await customerFormField(adminPage.getByRole('dialog'), 'name').fill(inlineCustomer);
    const options = '**/api/background-read?kind=entity-options*';
    const intercepted = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const failed = Promise.withResolvers<void>();
    await adminPage.route(
      `${options}customer-work*`,
      async (route) => {
        intercepted.resolve();
        await release.promise;
        // An answer of the server is final; a broken connection would be asked for once more.
        await route.fulfill({ status: 500 });
        failed.resolve();
      },
      { times: 1 },
    );
    const chosen = createJobDialog.getByRole('combobox').filter({ hasText: inlineCustomer });
    try {
      await customerCreateSubmit(adminPage).click();
      await expect(customerCreateHeading(adminPage)).toBeHidden();
      await waitForRouteIntercept(intercepted.promise);
      await expect(chosen).toBeVisible();
    } finally {
      release.resolve();
    }
    await waitForRouteIntercept(failed.promise);
    await expect(chosen).toBeVisible();
    const inlineJobNumber = `A1-INLINE-${world.runId}`;
    await createSiteButton(createJobDialog).click();
    await createSiteButton(createSiteDialog(adminPage)).click();
    const site = jobFormField(createJobDialog, 'site');
    await expect(site).toHaveText(CUSTOMER_TEXT.primarySite);
    await workCreateTab(createJobDialog, 'project').click();
    await customerPicker(createJobDialog).click();
    await customerPickerSearch(adminPage).fill(renamedCustomerName);
    await adminPage.getByRole('option').filter({ hasText: renamedCustomerName }).click();

    await expect(projectSitePicker(createJobDialog)).toBeEnabled();

    // On remount each draft still knows its own customer, even if neither lookup answers.
    await adminPage.route(options, (route) => route.abort());
    // A read whose connection breaks is sent once more by itself (lib/data/repeat-broken-read.ts), so both break.
    await adminPage.route('**/api/background-read?kind=client-relations*', (route) => route.abort(), {
      times: 2,
    });
    await workCreateTab(createJobDialog, 'job').click();
    await expect(site).toHaveText(WORK_CREATE_COPY.relationUnavailable);
    await expect(site).toBeDisabled();
    await expect(chosen).toBeVisible();
    await createJobDialog.getByRole('button', { name: SHARED_COPY.action.retry, exact: true }).click();
    await expect(site).toHaveText(CUSTOMER_TEXT.primarySite);
    await workCreateTab(createJobDialog, 'project').click();
    await expect(
      createJobDialog.getByRole('combobox').filter({ hasText: renamedCustomerName }),
    ).toBeVisible();
    await removeRoute(adminPage, options);
    await workCreateTab(createJobDialog, 'job').click();
    await fillJobNumber(workCreateJobNumberField(createJobDialog), inlineJobNumber);
    await createJobDialog.getByLabel(SHARED_COPY.field.title).fill(`A1 Inlineauftrag ${world.runId}`);
    await workCreateSubmit(adminPage, 'job').click();
    await expect(workCreateHeading(adminPage)).toBeHidden();
    // Deferred creation closes the dialog before persistence. Navigation must
    // not abort its queued save, and a visible optimistic draft is insufficient.
    await expect.poll(() => getJobCountByNumber(world.orgId, inlineJobNumber)).toBe(1);
    // The list re-reads the customer name after the deferred save lands; under suite
    // load that read can trail the persisted row. Give it 15 s, then reload once.
    const inlineRow = adminPage.getByRole('row').filter({ hasText: inlineJobNumber });
    try {
      await expect(inlineRow).toContainText(inlineCustomer);
    } catch {
      await adminPage.reload();
      await expect(inlineRow).toContainText(inlineCustomer);
    }
    await adminPage.goto(`/auftraege/${inlineJobNumber}`);
    await expect(visibleText(adminPage, inlineCustomer)).toBeVisible();
  });

  test('A1-R01: vollständige Auftragsdaten, Mehrfachzuweisung und Projektableitung [BASE-WORK-F01/F02/F05/F07]', async ({
    adminPage,
    employeePage,
    world,
  }) => {
    const customerName = `A1 Vollkunde ${world.runId}`;
    const projectNumber = `A1-FULL-P-${world.runId}`;
    const projectTitle = `A1 Vollständiges Projekt ${world.runId}`;
    const jobNumber = `A1-FULL-J-${world.runId}`;
    const jobTitle = `A1 Vollständiger Auftrag ${world.runId}`;
    const jobDescription = testData`Vollständige Auftragsbeschreibung`;
    const jobLocation = testData`Heizraum, Werkstraße 42`;
    const firstAssignee = world.users.employee.firstName;
    const secondAssignee = world.users.buero.firstName;
    const plannedDate = ownedBerlinDateAtOffset('a1-kunden', 65);

    await createCustomer(adminPage, customerName);
    await createProject(adminPage, {
      projectNumber,
      title: projectTitle,
      clientName: customerName,
    });
    await adminPage.goto(`/auftraege/projekt/${projectNumber}`);
    await expect(visibleText(adminPage, WORK_DETAIL_TEXT.projectHasNoJobs)).toBeVisible();
    await editMetadataTextField(adminPage, 'description', 'Vollständige Projektbeschreibung');

    await adminPage.goto('/auftraege');
    await workCreateButton(adminPage).click();
    const createDialog = workCreateDialog(adminPage);
    await workCreateTab(createDialog, 'job').click();
    await fillJobNumber(jobFormField(createDialog, 'number'), jobNumber);
    await jobFormField(createDialog, 'title').fill(jobTitle);
    await jobFormField(createDialog, 'description').fill(jobDescription);
    const project = jobFormField(createDialog, 'project');
    // Only the search result is stale. The project details return the current customer.
    const lookups = '**/api/background-read?kind=entity-options*';
    const oldName = testData`Früherer Kunde ${world.runId}`;
    const oldId = crypto.randomUUID();
    await adminPage.route(
      `${lookups}${projectNumber}*`,
      async (route) => {
        const response = await route.fetch();
        const optionSchema = z.object({ number: z.string().nullish() }).passthrough();
        const result = z
          .object({ options: z.array(optionSchema) })
          .passthrough()
          .parse(await response.json());
        const options = result.options.map((option) =>
          option.number === projectNumber
            ? { ...option, clientId: oldId, clientName: oldName, description: oldName }
            : option,
        );
        await route.fulfill({ response, json: { ...result, options } });
      },
      { times: 1 },
    );
    await project.click();
    await adminPage
      .getByPlaceholder(SHARED_COPY.picker.searchProject)
      .filter({ visible: true })
      .fill(projectNumber);
    await adminPage
      .getByRole('option')
      .filter({ hasText: projectNumber })
      .filter({ hasText: oldName })
      .click();
    await expect(jobFormField(createDialog, 'site')).toBeEnabled();
    await project.click();
    await adminPage.getByRole('option', { name: WORK_CREATE_COPY.noProject, exact: true }).click();
    await workCreateTab(createDialog, 'project').click();
    await adminPage.route(lookups, (route) => route.abort());
    await workCreateTab(createDialog, 'job').click();
    const inherited = createDialog.getByRole('combobox').filter({ hasText: customerName });
    await expect(inherited).toBeVisible();
    await removeRoute(adminPage, lookups);
    await inherited.click();
    await adminPage.getByRole('option', { name: SHARED_COPY.picker.noCustomer, exact: true }).click();

    await customerPicker(createDialog).click();
    const customerSearch = customerPickerSearch(adminPage);
    await customerSearch.fill(customerName);
    const customerOption = adminPage
      .getByRole('listbox')
      .getByRole('option')
      .filter({ hasText: customerName });
    await expect(customerOption).toBeVisible({ timeout: 10_000 });
    await customerOption.click();
    await createDialog.getByRole('radio', { name: JOB_PRIORITY_LABELS.hoch, exact: true }).check();
    await typeWorkCreatePlannedDate(createDialog, plannedDate.split('-').reverse().join(''));
    await typeIntoTimeInput(createDialog, 'job-time', '0815');
    await jobFormField(createDialog, 'duration').fill('2,5');
    await jobFormField(createDialog, 'location').fill(jobLocation);
    await employeeAssignmentPicker(createDialog).click();
    const employeeSearch = employeeAssignmentSearch(adminPage);
    await employeeSearch.fill(firstAssignee);
    await adminPage.getByRole('listbox').getByRole('option').filter({ hasText: firstAssignee }).click();
    await employeeSearch.fill(secondAssignee);
    await adminPage.getByRole('listbox').getByRole('option').filter({ hasText: secondAssignee }).click();
    await workCreateHeading(createDialog).click();
    await workCreateSubmit(createDialog, 'job').click();
    await expect(createDialog).toHaveCount(0);
    await confirmJobCreatePlanningIfAsked(adminPage, {
      orgId: world.orgId,
      jobNumber,
      reason: 'A1 Einsatz ist mit beiden abgestimmt.',
    });

    await expect.poll(() => getJobCountByNumber(world.orgId, jobNumber)).toBe(1);
    await adminPage.goto(`/auftraege/${jobNumber}`);
    const details = detailsRegion(adminPage);
    await expect(details).toContainText(jobNumber);
    await expect(details).toContainText(jobDescription);
    await expect(visibleText(adminPage, customerName)).toBeVisible();
    await expect(details).toContainText(JOB_PRIORITY_LABELS.hoch);
    await expect(details).toContainText(plannedDate.split('-').reverse().join('.'));
    await expect(details).toContainText('08:15');
    await expect(details).toContainText(formatDuration(150));
    await expect(details).toContainText(jobLocation);
    await expect(visibleText(adminPage, firstAssignee)).toBeVisible();
    await expect(visibleText(adminPage, secondAssignee)).toBeVisible();
    await expect(visibleText(adminPage, WORK_DETAIL_TEXT.noProject)).toBeVisible();
    await employeePage.goto('/auftraege');
    await expect(visibleText(employeePage, jobNumber)).toBeVisible();

    await adminPage.goto(`/auftraege/projekt/${projectNumber}`);
    await adminPage.getByRole('button', { name: SHARED_COPY.assignment.assign, exact: true }).click();
    const assignmentDialog = projectJobAssignmentDialog(adminPage);
    await projectJobPicker(assignmentDialog).click();
    await jobPickerSearch(adminPage).fill(jobNumber);
    await adminPage.getByRole('listbox').getByRole('option').filter({ hasText: jobNumber }).click();
    await dismissDialog(adminPage.getByRole('listbox'));
    await assignmentDialog.getByRole('button', { name: SHARED_COPY.action.save }).click();
    await expect(assignmentDialog).toHaveCount(0);
    await expect(visibleText(adminPage, jobNumber)).toBeVisible();
    await expect(visibleText(adminPage, '0%')).toBeVisible();

    await adminPage.goto(`/auftraege/projekt/${projectNumber}/${jobNumber}`);
    await expect(visibleText(adminPage, projectNumber)).toBeVisible();
    await expect.poll(() => getJobProjectNumber(world.orgId, jobNumber)).toBe(projectNumber);
    await setJobStatus(adminPage, 'in_progress');
    await adminPage.goto(`/auftraege/projekt/${projectNumber}`);
    await expect(visibleText(adminPage, PROJECT_STATUS_LABELS.in_bearbeitung)).toBeVisible();
    await expect(projectScheduleIndicators(adminPage)).not.toHaveCount(0);

    await lifecycleAction(adminPage, 'in_progress', 'cancelled').click();
    const cancelDialog = adminPage.getByRole('dialog');
    await workTransitionReasonField(cancelDialog).fill('Projektstatus im Grundstock bewusst übersteuert.');
    await workTransitionSave(cancelDialog).click();
    await expectWorkTransitionSaved(adminPage, workTransitionActionLabel('in_progress', 'cancelled'));
    await expect(lifecycleState(adminPage, 'cancelled')).toBeVisible();
    const deriveDialog = await confirmLifecycleReason(
      adminPage,
      'deriveAutomatically',
      'Projekt folgt wieder den Aufträgen.',
    );
    await expect(deriveDialog).toHaveCount(0);
    await expect(lifecycleState(adminPage, 'in_progress')).toBeVisible();

    await adminPage.goto(`/auftraege/projekt/${projectNumber}/${jobNumber}`);
    await setJobStatus(adminPage, 'execution_complete');
    await adminPage.goto(`/auftraege/projekt/${projectNumber}`);
    await expect(visibleText(adminPage, PROJECT_STATUS_LABELS.abgeschlossen)).toBeVisible();
    await expect(visibleText(adminPage, '100%')).toBeVisible();
  });

  test('A1-10/A1-14: Ein Kunde mit Arbeit wird archiviert statt gelöscht, Projektlöschung erhält die Arbeit', async ({
    adminPage,
    world,
  }) => {
    const customerName = `A1 Löschkunde ${world.runId}`;
    const linkedJobNumber = `A1-KD-${world.runId}`;
    const linkedProjectNumber = `A1-PD-${world.runId}`;
    await createCustomer(adminPage, customerName);
    await createProject(adminPage, {
      projectNumber: linkedProjectNumber,
      title: `A1 Kundenprojekt ${world.runId}`,
      clientName: customerName,
    });
    await createJob(adminPage, {
      jobNumber: linkedJobNumber,
      title: `A1 Kundenauftrag ${world.runId}`,
      projectNumber: linkedProjectNumber,
    });

    await adminPage.goto(`/auftraege/projekt/${linkedProjectNumber}`);
    await expect(visibleText(adminPage, linkedJobNumber)).toBeVisible();
    await expect(visibleText(adminPage, customerName)).toBeVisible();

    await openCustomerDetail(adminPage, customerName);
    await customerActionsButton(adminPage).click();
    const deleteCustomer = customerDeleteMenuItem(adminPage);
    await expect(deleteCustomer).toBeInViewport({ timeout: 5_000 });
    await deleteCustomer.click();
    const confirmCustomerDeletion = adminPage
      .getByRole('alertdialog')
      .getByRole('button', { name: SHARED_COPY.action.delete });
    await expectButtonTextContrast(adminPage, confirmCustomerDeletion);
    await confirmCustomerDeletion.click();
    // The server keeps a customer with work and the dialog offers archiving.
    await expect(customerArchiveInsteadDialog(adminPage)).toBeVisible();
    await archiveInsteadOfDeleting(adminPage);
    await expect(archivedCustomerNotice(adminPage)).toBeVisible();

    // The archived customer leaves the default list and stays under „Archivierte“.
    await adminPage.goto('/kunden');
    await expect(customerSearchField(adminPage)).toBeVisible();
    await expect(textInDom(adminPage, customerName)).toHaveCount(0);
    await showArchivedCustomers(adminPage);
    await expect(visibleText(adminPage, customerName)).toBeVisible();

    await adminPage.goto('/auftraege');
    await expect(visibleText(adminPage, linkedProjectNumber)).toBeVisible();
    await expandProjectButton(adminPage.getByRole('row', { name: new RegExp(linkedProjectNumber) })).click();
    await expect(visibleText(adminPage, linkedJobNumber)).toBeVisible();

    await adminPage.goto(`/auftraege/projekt/${linkedProjectNumber}`);
    await detailActionsButton(adminPage).click();
    const deleteProject = projectDeleteMenuItem(adminPage);
    await expect(deleteProject).toBeInViewport({ timeout: 5_000 });
    await deleteProject.click();
    await adminPage.getByRole('alertdialog').getByRole('button', { name: SHARED_COPY.action.delete }).click();
    await expect(adminPage).toHaveURL((url) => url.pathname === '/auftraege');
    await expect(visibleText(adminPage, linkedJobNumber)).toBeVisible();
    await adminPage.goto(`/auftraege/${linkedJobNumber}`);
    await expect(visibleText(adminPage, WORK_DETAIL_TEXT.noProject)).toBeVisible();
  });
});
