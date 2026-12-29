import { expect, type Locator, type Page } from '@playwright/test';
import { workLifecycleErrorMessage } from '../../../../components/auftraege/lifecycle/work-lifecycle-messages';
import {
  WORK_HANDOVER_STATE_LABELS,
  type WorkHandoverPackageState,
} from '../../../../lib/work-handover/types';
import {
  getWorkNextAction,
  WORK_BLOCKER_REASON_LABELS,
  WORK_DECLARED_KIND_LABELS,
  WORK_DEPENDENCY_EFFECT_LABELS,
  WORK_EXECUTION_LABELS,
  workTransitionActionLabel,
  type WorkBlocker,
  type WorkBlockerReason,
  type WorkDeclaredDependencyKind,
  type WorkDependencyEffect,
  type WorkExecutionState,
} from '../../../../lib/work-lifecycle/types';
import { expectDefined } from '../../../../lib/testing/spec-support/expect-defined';
import { usableContentTarget } from '../browser-observation';
import { getJobCountByNumber } from '../db/work';
import { dismissDialog, pressKey } from './interaction';
import {
  assignDespiteQualificationWarning,
  confirmed,
  customerPicker,
  customerPickerSearch,
  detailsRegion,
  employeeAssignmentPicker,
  employeeAssignmentSearch,
  escapeRegExp,
  expectGone,
  listPager,
  metadataField,
  pageHeader,
  pendingRow,
  confirmPlanningWarning,
  planningWarningDialog,
  selectFromSearchable,
  SHARED_COPY,
  toggleInSearchableMulti,
  typeIntoDatePicker,
  typeIntoDatePickerById,
  visibleMatchingText,
  visibleText,
} from './shared';

/**
 * Copy of the work lifecycle card, its dialogs, the handover section and the
 * field work pack that no pure product module owns. State names, transition
 * buttons, blocker reasons, dependency vocabulary and refusal sentences come
 * from their product owners instead.
 */
const LIFECYCLE_COPY = {
  savingStatus: 'Arbeitsstand wird gespeichert',
  savedBanner: 'Arbeitsstand wurde aktualisiert.',
  header: 'Arbeitsstand',
  readiness: 'Einsatzbereitschaft',
  nextStepPrefix: 'Nächster Schritt: ',
  remoteUpdateHint: 'Während der Eingabe hat sich der Arbeitsstand geändert.',
  noMaterialDemand: 'Kein Materialbedarf geplant.',
  noAssignees: 'Niemand zugewiesen.',
  noVisit: 'Kein Termin geplant.',
  resolvedBlockers: 'Gelöste Blocker',
  linkedWork: 'Verknüpfte Arbeit',
  declaredDependency: 'Deklarierte Voraussetzung',
  managerException: 'Manager-Ausnahme verwenden',
} as const;

/** The card's buttons other than the state transitions. */
const LIFECYCLE_CARD_ACTIONS = {
  park: 'Parken',
  continuePlanning: 'Weiterplanen',
  addBlocker: 'Blocker hinzufügen',
  resolveBlocker: 'Lösen',
  reopenBlocker: 'Wieder öffnen',
  addDependency: 'Voraussetzung hinzufügen',
  deriveAutomatically: 'Automatisch ableiten',
  completionChecks: 'Abschlussprüfungen',
} as const;

/** The submit button of the reason dialog that each card action opens. */
const REASON_DIALOG_SUBMIT = {
  resolveBlocker: 'Lösen',
  reopenBlocker: 'Wieder öffnen',
  continuePlanning: 'Weiterführen',
  deriveAutomatically: 'Automatisch ableiten',
} as const;

const LIFECYCLE_BADGES = {
  planned: 'Geplant',
  unplanned: 'Nicht geplant',
  parked: 'Geparkt',
  derived: 'Automatisch abgeleitet',
} as const;

const READINESS_STATES = {
  ok: 'Erfüllt',
  warning: 'Prüfen',
  unknown: 'Nicht bewertet',
} as const;

const DEPENDENCY_ROW_ACTIONS = {
  fulfil: 'Erfüllt',
  reopen: 'Wieder öffnen',
  remove: 'Voraussetzung entfernen',
} as const;

const DEPENDENCY_STATES = { satisfied: 'erfüllt', open: 'offen' } as const;

/** The card's buttons other than the state transitions, by purpose. */
type LifecycleCardAction = keyof typeof LIFECYCLE_CARD_ACTIONS;
type LifecycleReasonAction = keyof typeof REASON_DIALOG_SUBMIT;
type LifecycleBadge = keyof typeof LIFECYCLE_BADGES;
export type ReadinessState = keyof typeof READINESS_STATES;
/** The refusal codes whose sentence a spec asserts. */
type LifecycleRefusal = Parameters<typeof workLifecycleErrorMessage>[0];

/** States from which a button moves the work into execution. */
const INTO_EXECUTION_ORIGINS = ['not_started', 'interrupted', 'execution_complete'] as const;

export function workHandoverSection(page: Page): Locator {
  return page.getByRole('main').getByTestId('work-handover-section');
}

export function workLifecycleCard(page: Page): Locator {
  return confirmed(page.getByRole('main').getByTestId('work-lifecycle-card'));
}

/** The reason field of an open lifecycle transition dialog. */
export function workTransitionReasonField(dialog: Locator): Locator {
  return dialog.locator('#work-transition-reason');
}

/** Proves no copy of the lifecycle card in the DOM offers a button with this name. */
export async function expectNoLifecycleCardButton(page: Page, buttonName: string): Promise<void> {
  await expect(page.getByTestId('work-lifecycle-card').getByRole('button', { name: buttonName })).toHaveCount(
    0,
  );
}

/** Proves no copy of the field work pack exists in the DOM. */
export async function expectNoFieldWorkPack(page: Page): Promise<void> {
  await expect(page.getByTestId('field-work-pack')).toHaveCount(0);
}

/** The contact card of the field work pack. */
export function fieldWorkPackContact(page: Page): Locator {
  return page.getByRole('main').getByTestId('field-work-pack-contact');
}

// ---------------------------------------------------------------------------
// Work lifecycle: the one owner of the transition buttons, the state badge
// and the transition dialog (P1-14).

/** The button that moves the work from one state to the next, named by the product's own label. */
export function lifecycleAction(page: Page, from: WorkExecutionState, to: WorkExecutionState): Locator {
  return transitionControl(page, workTransitionActionLabel(from, to));
}

function transitionControl(page: Page, name: string) {
  const primary = page.getByRole('main').getByTestId('field-primary-next-action');
  return workLifecycleCard(page)
    .getByRole('button', { name, exact: true })
    .or(
      primary.and(
        page.getByRole('button', {
          name:
            name === workTransitionActionLabel('in_progress', 'execution_complete')
              ? 'Einsatz abschließen'
              : name,
          exact: true,
        }),
      ),
    );
}

/** The button that moves the work into execution, whichever state it comes from. */
export function lifecycleIntoExecutionAction(page: Page): Locator {
  const names = INTO_EXECUTION_ORIGINS.map((from) =>
    escapeRegExp(workTransitionActionLabel(from, 'in_progress')),
  );
  const button = page.getByRole('button', { name: new RegExp(`^(?:${names.join('|')})$`) });
  return workLifecycleCard(page)
    .getByRole('button')
    .or(page.getByRole('main').getByTestId('field-primary-next-action'))
    .and(button);
}

/** The card header: state badge, planning badges and the next step. */
function lifecycleHeader(page: Page): Locator {
  return workLifecycleCard(page).getByRole('region', { name: LIFECYCLE_COPY.header, exact: true });
}

/** The execution state as the card header names it. */
export function lifecycleState(page: Page, state: WorkExecutionState): Locator {
  const record = confirmed(page.getByRole('main').locator('[data-job-state]'));
  return lifecycleHeader(page).or(record).getByText(WORK_EXECUTION_LABELS[state], { exact: true });
}

export function lifecycleBadge(page: Page, badge: LifecycleBadge): Locator {
  const record = confirmed(page.getByRole('main').locator('[data-job-state]'));
  return lifecycleHeader(page).or(record).getByText(LIFECYCLE_BADGES[badge], { exact: true });
}

/**
 * A whole open blocker row for getWorkNextAction, which reads only its kind and
 * state; the other columns are inert placeholders.
 */
function openBlockerRow(kind: WorkBlocker['kind']): WorkBlocker {
  return {
    created_at: '',
    created_by: null,
    details: null,
    id: '',
    instruction_item_id: null,
    is_legacy: false,
    job_id: null,
    kind,
    legacy_source: null,
    next_review_date: null,
    organization_id: '',
    parent_project_parking_blocker_id: null,
    project_id: null,
    reason: null,
    resolution_note: null,
    resolved_at: null,
    resolved_by: null,
    responsible_employee_record_id: null,
    state: 'open',
    updated_at: '',
    updated_by: null,
    version: 0,
  };
}

/**
 * The next step the header names for this state, or for an open blocker or
 * parking, which the product puts first.
 */
export function lifecycleNextStep(
  page: Page,
  state: WorkExecutionState,
  openBlocker?: WorkBlocker['kind'],
): Locator {
  const blockers = openBlocker ? [openBlockerRow(openBlocker)] : [];
  // A scheduled and staffed job, or a field worker's view: the step is the work itself.
  const nextAction = getWorkNextAction(
    { executionState: state, blockers, dependencies: [], readiness: null },
    false,
  );
  return lifecycleHeader(page).getByText(`${LIFECYCLE_COPY.nextStepPrefix}${nextAction}`, { exact: true });
}

/** The card's other buttons (park, blockers, dependencies, project derivation). */
export function lifecycleCardAction(page: Page, action: LifecycleCardAction): Locator {
  return workLifecycleCard(page).getByRole('button', { name: LIFECYCLE_CARD_ACTIONS[action], exact: true });
}

/**
 * The button's name, for absence checks that must not narrow it to an exact
 * match or to the card inside main.
 */
export function lifecycleCardActionName(action: LifecycleCardAction): string {
  return LIFECYCLE_CARD_ACTIONS[action];
}

/** The readiness section's title text inside the card. */
export function lifecycleReadinessTitle(page: Page): Locator {
  return workLifecycleCard(page).getByText(LIFECYCLE_COPY.readiness);
}

/** A state tab of the Aufträge list with its count, as „Unterbrochen 1“. */
export function workListStateFilter(page: Page, state: WorkExecutionState, count: number): Locator {
  return page.getByRole('tab', {
    name: new RegExp(`^${escapeRegExp(WORK_EXECUTION_LABELS[state])}\\s+${count}$`),
  });
}

/** The hint that the state changed while a card dialog was open. */
export function lifecycleRemoteUpdateHint(page: Page): Locator {
  return visibleText(page, LIFECYCLE_COPY.remoteUpdateHint);
}

/** The banner that confirms a saved state change. */
export function lifecycleSavedBanner(page: Page): Locator {
  return page.getByRole('alert').filter({ hasText: LIFECYCLE_COPY.savedBanner });
}

/** A banner that names this lifecycle refusal. */
export function lifecycleRefusalBanner(page: Page, refusal: LifecycleRefusal): Locator {
  return page.getByRole('alert').filter({ hasText: workLifecycleErrorMessage(refusal) });
}

/** The refusal sentence inside a lifecycle dialog that stays open. */
export function lifecycleDialogRefusal(dialog: Locator, refusal: LifecycleRefusal): Locator {
  return dialog.getByText(workLifecycleErrorMessage(refusal));
}

/** Every dialog the lifecycle card opens: transitions, blockers, dependencies and reasons. */
export function workLifecycleDialog(page: Page): Locator {
  return page.getByRole('dialog');
}

/** The transition dialog's save button. */
export function workTransitionSave(dialog: Locator): Locator {
  return dialog.getByRole('button', { name: SHARED_COPY.action.saveChange });
}

/** The dialog's cancel button. */
export function workLifecycleDialogCancel(dialog: Locator): Locator {
  return dialog.getByRole('button', { name: SHARED_COPY.action.cancel });
}

/**
 * The status dialog closes with the click and the card shows the chosen state
 * at once. The write is over when the header spinner ends, and it was accepted
 * when the chosen state is no longer offered: a refusal restores the previous
 * state and its button.
 */
export async function expectWorkTransitionSaved(page: Page, label: string): Promise<void> {
  const lifecycle = workLifecycleCard(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectGone(lifecycle.getByRole('status', { name: LIFECYCLE_COPY.savingStatus }));
  await expectGone(transitionControl(page, label));
}

/**
 * Changes the work state through the card: clicks the step's button, gives the
 * reason when one is passed and saves. With `outcome: 'saved'` (the default)
 * it waits until the change is saved; with `'submitted'` it returns after the
 * click, for a refusal the caller asserts.
 */
export async function transitionWork(
  page: Page,
  from: WorkExecutionState,
  to: WorkExecutionState,
  options: { reason?: string; outcome?: 'saved' | 'submitted' } = {},
): Promise<void> {
  await lifecycleAction(page, from, to).click();
  const dialog = workLifecycleDialog(page);
  if (options.reason) await dialog.locator('#work-transition-reason').fill(options.reason);
  await workTransitionSave(dialog).click();
  if (options.outcome !== 'submitted')
    await expectWorkTransitionSaved(page, workTransitionActionLabel(from, to));
}

/**
 * Moves the work into execution through whichever into-execution button the
 * card offers (start, resume after an interruption, reopen finished work).
 */
export async function moveWorkIntoExecution(page: Page, reason?: string): Promise<void> {
  const button = lifecycleIntoExecutionAction(page);
  const label = (await button.textContent())?.trim();
  const from = INTO_EXECUTION_ORIGINS.find(
    (origin) => workTransitionActionLabel(origin, 'in_progress') === label,
  );
  if (!from) throw new Error(`No into-execution step is named "${label ?? ''}".`);
  await transitionWork(page, from, 'in_progress', reason ? { reason } : {});
}

/**
 * Completes the execution as a manager. `managerException: 'use'` ticks the
 * exception when the dialog offers it and always gives the reason; `'unused'`
 * asserts that the exception stays unticked and gives the reason only when the
 * dialog asks for one. Waits until the completion is saved, not only until the
 * dialog closed: the card keeps saving after the dialog closes.
 */
export async function completeExecutionAsManager(
  page: Page,
  options: { reason: string; managerException: 'use' | 'unused' },
): Promise<void> {
  await lifecycleAction(page, 'in_progress', 'execution_complete').click();
  const dialog = workLifecycleDialog(page);
  const exception = dialog.getByRole('checkbox', { name: LIFECYCLE_COPY.managerException });
  const reason = dialog.locator('#work-transition-reason');
  // The card's dialogs load on demand: read the optional exception only once
  // the dialog's own save button shows that its form has rendered.
  await expect(workTransitionSave(dialog)).toBeVisible();
  if (options.managerException === 'use') {
    if (await exception.isVisible()) await exception.check();
    await reason.fill(options.reason);
  } else {
    if (await exception.isVisible()) await expect(exception).not.toBeChecked();
    if (await reason.isVisible()) await reason.fill(options.reason);
  }
  await workTransitionSave(dialog).click();
  await expectWorkTransitionSaved(page, workTransitionActionLabel('in_progress', 'execution_complete'));
}

/** The readiness section of the card. */
export function lifecycleReadiness(page: Page): Locator {
  return workLifecycleCard(page).getByRole('region', { name: LIFECYCLE_COPY.readiness, exact: true });
}

/** Readiness state badges with this state inside the scope. */
export function readinessStateBadges(scope: Locator, state: ReadinessState): Locator {
  return scope.getByText(READINESS_STATES[state], { exact: true });
}

/** What readiness misses before it can assess capacity and qualifications: people, or a date. */
export function readinessMissingPlan(page: Page, reason: 'no_assignees' | 'no_visit'): Locator {
  return lifecycleReadiness(page).getByText(
    reason === 'no_assignees' ? LIFECYCLE_COPY.noAssignees : LIFECYCLE_COPY.noVisit,
    { exact: true },
  );
}

/** A readiness detail that names this person, as a capacity or qualification warning does. */
export function readinessDetailFor(page: Page, personName: string): Locator {
  return lifecycleReadiness(page).getByText(new RegExp(`^${escapeRegExp(personName)}: `));
}

/** The manager's next step while unstarted work has no visit or nobody on it. */
export function lifecyclePlanningNextStep(page: Page, reason: 'no_assignees' | 'no_visit'): Locator {
  const nextAction = getWorkNextAction(
    {
      executionState: 'not_started',
      blockers: [],
      dependencies: [],
      readiness: { dimensions: [], unplannedReason: reason, snapshot: [] },
    },
    true,
  );
  return lifecycleHeader(page).getByText(`${LIFECYCLE_COPY.nextStepPrefix}${nextAction}`, { exact: true });
}

export function lifecycleNoMaterialDemand(page: Page): Locator {
  return workLifecycleCard(page).getByText(LIFECYCLE_COPY.noMaterialDemand, { exact: true });
}

/** Opens the disclosure that lists the resolved blockers. */
export async function openResolvedBlockers(page: Page): Promise<void> {
  await workLifecycleCard(page).getByText(LIFECYCLE_COPY.resolvedBlockers, { exact: true }).click();
}

/**
 * Opens a blocker dialog from the card, picks the reason and gives the details,
 * then saves. Returns the dialog so that the caller waits for it to close.
 */
export async function addWorkBlocker(
  page: Page,
  input: { reason: WorkBlockerReason; details: string },
): Promise<Locator> {
  await lifecycleCardAction(page, 'addBlocker').click();
  const dialog = workLifecycleDialog(page);
  await selectFromSearchable(
    page,
    dialog.locator('#work-blocker-reason'),
    WORK_BLOCKER_REASON_LABELS[input.reason],
  );
  await dialog.locator('#work-blocker-details').fill(input.details);
  await dialog.getByRole('button', { name: SHARED_COPY.action.save, exact: true }).click();
  return dialog;
}

/**
 * Parks the work from the card with reason, details, responsible person and
 * review date, then saves. Returns the dialog so that the caller waits for it
 * to close.
 */
export async function parkWork(
  page: Page,
  input: { reason: WorkBlockerReason; details: string; responsibleName: string; reviewDate: string },
): Promise<Locator> {
  await lifecycleCardAction(page, 'park').click();
  const dialog = workLifecycleDialog(page);
  await selectFromSearchable(
    page,
    dialog.locator('#work-blocker-reason'),
    WORK_BLOCKER_REASON_LABELS[input.reason],
  );
  await dialog.locator('#work-blocker-details').fill(input.details);
  await selectFromSearchable(page, dialog.locator('#work-blocker-owner'), input.responsibleName);
  await typeIntoDatePickerById(dialog, 'work-blocker-review', input.reviewDate);
  await dialog.getByRole('button', { name: SHARED_COPY.action.save, exact: true }).click();
  return dialog;
}

/**
 * Runs a card action that asks for a reason (resolve or reopen a blocker,
 * continue planning parked work, derive a project automatically) and submits
 * it. Returns the dialog so that the caller waits for it to close.
 */
export async function confirmLifecycleReason(
  page: Page,
  action: LifecycleReasonAction,
  reason: string,
): Promise<Locator> {
  await lifecycleCardAction(page, action).click();
  const dialog = workLifecycleDialog(page);
  await dialog.locator('#work-reason').fill(reason);
  await dialog.getByRole('button', { name: REASON_DIALOG_SUBMIT[action], exact: true }).click();
  return dialog;
}

/**
 * Opens the dependency dialog, picks the work it depends on and submits.
 * Returns the dialog: a refusal keeps it open with its sentence.
 */
export async function addWorkDependency(page: Page, target: string): Promise<Locator> {
  await lifecycleCardAction(page, 'addDependency').click();
  const dialog = workLifecycleDialog(page);
  await selectFromSearchable(page, dialog.locator('#dependency-target'), target);
  await dialog.getByRole('button', { name: SHARED_COPY.action.add, exact: true }).click();
  return dialog;
}

/**
 * Adds a declared prerequisite with its kind and description; without an
 * effect the dialog keeps its default. Returns the dialog.
 */
export async function addDeclaredWorkDependency(
  page: Page,
  input: { kind: WorkDeclaredDependencyKind; description: string; effect?: WorkDependencyEffect },
): Promise<Locator> {
  await lifecycleCardAction(page, 'addDependency').click();
  const dialog = workLifecycleDialog(page);
  await dialog.locator('#dependency-type').click();
  await page.getByRole('option', { name: LIFECYCLE_COPY.declaredDependency }).click();
  await selectFromSearchable(
    page,
    dialog.locator('#dependency-target'),
    WORK_DECLARED_KIND_LABELS[input.kind],
  );
  await dialog.locator('#dependency-description').fill(input.description);
  if (input.effect) {
    await dialog.locator('#dependency-effect').click();
    await page.getByRole('option', { name: WORK_DEPENDENCY_EFFECT_LABELS[input.effect] }).click();
  }
  await dialog.getByRole('button', { name: SHARED_COPY.action.add, exact: true }).click();
  return dialog;
}

/** A dependency row of the card, by its description; linked work has the generic name. */
export function workDependencyRow(page: Page, description?: string): Locator {
  return confirmed(
    workLifecycleCard(page)
      .getByTestId('work-dependency-row')
      .filter({ hasText: description ?? LIFECYCLE_COPY.linkedWork }),
  );
}

/** The satisfaction text of a dependency row. */
export function workDependencyState(row: Locator, state: keyof typeof DEPENDENCY_STATES): Locator {
  return row.getByText(new RegExp(DEPENDENCY_STATES[state]));
}

/**
 * Runs a row action that asks for a reason (mark fulfilled, reopen, remove)
 * and submits it. Returns the dialog so that the caller waits for it to close.
 */
export async function changeWorkDependency(
  page: Page,
  row: Locator,
  action: keyof typeof DEPENDENCY_ROW_ACTIONS,
  reason: string,
): Promise<Locator> {
  const button = row.getByRole('button', { name: DEPENDENCY_ROW_ACTIONS[action] });
  if (action === 'fulfil') await button.click();
  else await button.click();
  const dialog = workLifecycleDialog(page);
  await dialog.locator('#work-reason').fill(reason);
  const submit = action === 'remove' ? SHARED_COPY.action.remove : SHARED_COPY.action.save;
  await dialog.getByRole('button', { name: submit }).click();
  return dialog;
}

/** The satisfaction word of a dependency row, for toContainText. */
export function workDependencyStateLabel(state: keyof typeof DEPENDENCY_STATES): string {
  return DEPENDENCY_STATES[state];
}

const DEPENDENCY_APPROVAL_COPY = { open: 'Freigabe verknüpfen', submit: SHARED_COPY.action.link } as const;

/**
 * Links an internal Arbeitsnachweis approval to a declared approval
 * prerequisite and submits. Returns the dialog so that the caller waits for it
 * to close.
 */
export async function linkWorkDependencyApproval(
  page: Page,
  row: Locator,
  input: { artifactTitle: string; reason: string },
): Promise<Locator> {
  await row.getByRole('button', { name: DEPENDENCY_APPROVAL_COPY.open }).click();
  const dialog = workLifecycleDialog(page);
  await selectFromSearchable(page, dialog.locator('#dependency-artifact-approval'), input.artifactTitle);
  await dialog.locator('#dependency-artifact-reason').fill(input.reason);
  await dialog.getByRole('button', { name: DEPENDENCY_APPROVAL_COPY.submit, exact: true }).click();
  return dialog;
}

/** The gate line of the opened „Abschlussprüfungen“ that counts open formal approvals. */
export function lifecyclePendingFormalApprovals(page: Page): Locator {
  return workLifecycleCard(page).getByText(/formale Freigaben offen/);
}

/** The titles of the card's dialogs other than a transition, by the action that opens them. */
const LIFECYCLE_DIALOG_TITLES = {
  addBlocker: 'Blocker erfassen',
  addDependency: 'Voraussetzung hinzufügen',
  fulfilDependency: 'Voraussetzung als erfüllt markieren',
  linkApproval: DEPENDENCY_APPROVAL_COPY.open,
} as const;

/** A dialog of the lifecycle card, named by its title. */
export function workLifecycleDialogNamed(page: Page, dialog: keyof typeof LIFECYCLE_DIALOG_TITLES): Locator {
  return page.getByRole('dialog', { name: LIFECYCLE_DIALOG_TITLES[dialog], exact: true });
}

/** The transition dialog of one step, named by the step's own label. */
export function workTransitionDialog(page: Page, from: WorkExecutionState, to: WorkExecutionState): Locator {
  return page.getByRole('dialog', { name: workTransitionActionLabel(from, to), exact: true });
}

/** A reason action of a dependency row (mark fulfilled, reopen, remove). */
export function workDependencyRowAction(row: Locator, action: keyof typeof DEPENDENCY_ROW_ACTIONS): Locator {
  return row.getByRole('button', { name: DEPENDENCY_ROW_ACTIONS[action] });
}

/** The row's action that links an Arbeitsnachweis approval to a declared approval prerequisite. */
export function workDependencyApprovalAction(row: Locator): Locator {
  return row.getByRole('button', { name: DEPENDENCY_APPROVAL_COPY.open });
}

/** Later-slice modules that the work page of this phase never names. */
export const WORK_PAGE_LATER_SLICE_TERMS = ['Arbeitspack', 'Geräteakte', 'Rechnung erstellen'] as const;

// ---------------------------------------------------------------------------
// Job detail (BASE-WORK): header menu, edit dialog, planned date, Details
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

const INSTRUCTION_EDITOR_COPY = {
  newItem: 'Neuen Schritt eingeben',
  editItem: 'Schritt bearbeiten',
  moveUp: 'Schritt nach oben verschieben',
  details: 'Schrittdetails bearbeiten',
  createdBy: 'Erstellt von',
  statusChangedBy: { done: 'Zuletzt erledigt von', open: 'Zuletzt offen von' },
  detailsField: {
    group: 'Gruppe',
    notes: 'Hinweise',
    evidenceDescription: 'Nachweisbeschreibung',
    evidenceCategory: 'Nachweiskategorie',
  },
  evidenceFulfilled: /^Nachweis erfüllt:/,
} as const;

/** Evidence categories as the template editor and the item details dialog name them. */
const EVIDENCE_CATEGORY_LABELS = { report: 'Bericht', other: 'Sonstiges' } as const;

/** Adds a checklist point through the manager's draft row: types it and presses Enter. */
export async function addJobInstruction(page: Page, content: string): Promise<void> {
  const field = page.getByRole('textbox', { name: INSTRUCTION_EDITOR_COPY.newItem });
  await field.fill(content);
  await pressKey(page, 'Enter', { into: field });
}

/** Every editable text field of the manager's persisted checklist points, in list order. */
export function jobInstructionEditorFields(page: Page): Locator {
  return page.getByRole('textbox', { name: INSTRUCTION_EDITOR_COPY.editItem });
}

/**
 * A checklist row by its server id as the list shows it, unconfirmed state
 * included: for the first-frame feedback of a row action, never for a saved
 * result.
 */
function jobInstructionRowAsShown(page: Page, rowId: string): Locator {
  return page
    .getByRole('main')
    .getByTestId('job-instruction-item')
    .and(page.locator(`[data-row-id="${rowId}"]`));
}

/**
 * The manager's confirmed checklist row whose text field holds exactly this
 * content, that field, and the same row as shown while an action on it is
 * pending. Found by position among the confirmed rows (an optimistic row
 * changes its id when the server confirms it), then held by its server id.
 */
export async function jobInstructionEditorRow(
  page: Page,
  content: string,
): Promise<{ row: Locator; field: Locator; shown: Locator }> {
  const rows = confirmed(page.getByRole('main').getByTestId('job-instruction-item')).filter({
    has: jobInstructionEditorFields(page),
  });
  const fields = rows.getByRole('textbox', { name: INSTRUCTION_EDITOR_COPY.editItem });
  let index = -1;
  // The confirmed rows only: an optimistic point joins them once the server's row replaced it.
  await expect
    .poll(
      async () => {
        const values = await fields.evaluateAll((elements: HTMLTextAreaElement[]) =>
          elements.map((element) => element.value),
        );
        index = values.indexOf(content);
        return index;
      },
      { message: `A confirmed checklist point holds the text "${content}"` },
    )
    .toBeGreaterThanOrEqual(0);
  const rowId = expectDefined(await rows.nth(index).getAttribute('data-row-id'), 'the checklist row id');
  const shown = jobInstructionRowAsShown(page, rowId);
  const row = confirmed(shown);
  return { row, field: row.getByRole('textbox', { name: INSTRUCTION_EDITOR_COPY.editItem }), shown };
}

export function jobInstructionMoveUp(row: Locator): Locator {
  return row.getByRole('button', { name: INSTRUCTION_EDITOR_COPY.moveUp });
}

/** The details buttons of every manager row, in list order. */
export function jobInstructionDetailsButtons(page: Page): Locator {
  return page.getByRole('button', { name: INSTRUCTION_EDITOR_COPY.details });
}

/**
 * The last row's details button. Manager rows render their text in a
 * textarea, so a row cannot be found by its text; callers assert the row count
 * first.
 */
export function lastJobInstructionDetailsButton(page: Page): Locator {
  return jobInstructionDetailsButtons(page).last();
}

export function jobInstructionDetailsDialog(page: Page): Locator {
  return page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: INSTRUCTION_EDITOR_COPY.details }),
  });
}

/**
 * Opens the last row's details dialog with one click. The server HTML shows
 * the button before React attaches its handler, so a click on it opens
 * nothing; the job detail marks its content usable from a mount effect
 * (components/shared/usable-content.tsx), which runs only after the content
 * hydrated. Callers assert the row count first.
 */
export async function openLastJobInstructionDetails(page: Page): Promise<Locator> {
  await expect(usableContentTarget(page, 'auftrag').locator).toBeVisible();
  await lastJobInstructionDetailsButton(page).click();
  const dialog = jobInstructionDetailsDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

export function jobInstructionDetailsField(
  dialog: Locator,
  field: keyof typeof INSTRUCTION_EDITOR_COPY.detailsField,
): Locator {
  return dialog.getByLabel(INSTRUCTION_EDITOR_COPY.detailsField[field]);
}

/** An evidence category option of an open category select. */
export function evidenceCategoryOption(page: Page, category: keyof typeof EVIDENCE_CATEGORY_LABELS): Locator {
  return page.getByRole('option', { name: EVIDENCE_CATEGORY_LABELS[category], exact: true });
}

/** The creation line of a checklist point by this person's first name. */
export function instructionCreatedBy(page: Page, firstName: string): Locator {
  return visibleText(page, `${INSTRUCTION_EDITOR_COPY.createdBy} ${firstName}`);
}

/** The last status change line of a checklist point by this person's first name. */
export function instructionStatusChangedBy(
  page: Page,
  markedAs: keyof typeof INSTRUCTION_EDITOR_COPY.statusChangedBy,
  firstName: string,
): Locator {
  return visibleText(page, `${INSTRUCTION_EDITOR_COPY.statusChangedBy[markedAs]} ${firstName}`);
}

/** The fulfilled evidence line of a checklist row. */
export function instructionEvidenceFulfilled(item: Locator): Locator {
  return item.getByText(INSTRUCTION_EDITOR_COPY.evidenceFulfilled);
}

// ---------------------------------------------------------------------------
// The Aufträge list (BASE-WORK-F08): its active section, filters, columns and
// the per-user column settings.

const WORK_LIST_COPY = {
  section: 'Aktuelle Aufträge und Projekte',
  pager: 'Aktuelle Aufträge',
  search: 'Titel, Nummer, Kunde, Ort …',
  phoneFilter: 'Filter',
  filter: { worker: 'Monteur', date: 'Termin', customer: 'Kunde', type: 'Typ' },
  onlyProjects: 'Nur Projekte',
  undated: 'Ohne Termin',
  resetFilters: 'Alle zurücksetzen',
  expandProject: 'Projekt aufklappen',
  group: { parking: /Parkplatz/, archive: /Archiv/ },
  column: { customer: 'Kunde' },
  columnSettings: { save: 'Ansicht speichern', saved: 'Deine Aufträge-Spalten wurden gespeichert.' },
} as const;

/** The sortable column headings of the list, in display order. */
export const WORK_LIST_SORT_COLUMNS = ['Auftrag', 'Nr', 'Kunde', 'Status', 'Priorität', 'Datum'] as const;

/** The list's „Aktuelle Aufträge und Projekte“ section. */
export function workListSection(page: Page): Locator {
  return page.getByRole('region', { name: WORK_LIST_COPY.section, exact: true });
}

/** The pagination navigation of the list's active section. */
export function workListPager(page: Page): Locator {
  return listPager(page, WORK_LIST_COPY.pager);
}

/** The list's search; desktop and mobile render the same search, so this is the visible copy. */
export function visibleJobSearch(page: Page): Locator {
  return page.getByPlaceholder(WORK_LIST_COPY.search).filter({ visible: true }).first();
}

/** A sort button of the list's column headers; responsive headers duplicate it, so this is the visible one. */
export function visibleSortButton(
  section: Locator,
  column: (typeof WORK_LIST_SORT_COLUMNS)[number],
): Locator {
  return section.getByRole('button', { name: column, exact: true }).filter({ visible: true }).first();
}

/** The phone's button that opens the filter sheet of a list, with its active count. */
export function workListFilterToggle(list: Locator): Locator {
  // „Filter“ with its active count, never an empty list's „Filter zurücksetzen“.
  return list.getByRole('button', { name: new RegExp(`^${WORK_LIST_COPY.phoneFilter}(?:\\s*\\d+)?$`) });
}

type WorkListFilter = keyof typeof WORK_LIST_COPY.filter;

/** Opens one filter of the section's desktop row and returns its popover. */
export async function openWorkListFilter(
  page: Page,
  section: Locator,
  filter: WorkListFilter,
): Promise<Locator> {
  const label = WORK_LIST_COPY.filter[filter];
  // The filter's own button, never its chip „… entfernen“.
  await section.getByRole('button', { name: new RegExp(`^${label}: (?!.* entfernen$)`) }).click();
  const popover = page.getByRole('dialog', { name: label, exact: true });
  await expect(popover).toBeVisible();
  return popover;
}

/** The removable chip of an active filter. */
export function workListFilterChip(section: Locator, filter: WorkListFilter, value: string): Locator {
  return section.getByRole('button', {
    name: `${WORK_LIST_COPY.filter[filter]}: ${value} entfernen`,
    exact: true,
  });
}

/**
 * Picks one record in the customer or worker filter and closes it. Customers are searched on the server
 * one page at a time, so the name is typed before the option is chosen.
 */
export async function chooseWorkListRecord(
  page: Page,
  section: Locator,
  filter: 'customer' | 'worker',
  name: string,
): Promise<void> {
  const popover = await openWorkListFilter(page, section, filter);
  await popover.getByRole('combobox', { name: WORK_LIST_COPY.filter[filter] }).click();
  const listbox = page.getByRole('listbox').filter({ visible: true });
  await expect(listbox).toBeVisible();
  await listbox.locator('..').getByRole('textbox').fill(name);
  await listbox.getByRole('option', { name, exact: true }).click();
  await dismissDialog(listbox);
  await dismissDialog(popover);
}

/** Shows projects only and closes the type filter. */
export async function showOnlyProjects(page: Page, section: Locator): Promise<void> {
  const popover = await openWorkListFilter(page, section, 'type');
  await popover.getByRole('radio', { name: WORK_LIST_COPY.onlyProjects, exact: true }).check();
  await dismissDialog(popover);
}

/** The date filter's choice of work without a date. */
export function undatedWorkChoice(dateFilter: Locator): Locator {
  return dateFilter.getByRole('button', { name: WORK_LIST_COPY.undated, exact: true });
}

export function workListResetFilters(section: Locator): Locator {
  return section.getByRole('button', { name: WORK_LIST_COPY.resetFilters });
}

/** The filter sheet a list's filter button opens on a phone. */
export function workListFilterSheet(page: Page): Locator {
  return page.getByRole('dialog', { name: WORK_LIST_COPY.phoneFilter, exact: true });
}

/** The actions menu button of the job or project with this number: its table row, or its card on a phone. */
export function workListRowActionsButton(page: Page, number: string): Locator {
  const section = workListSection(page);
  return confirmed(
    section
      .getByRole('row')
      .or(section.locator('div:has(> [data-slot="list-row"])'))
      .filter({ has: page.getByText(number, { exact: true }), visible: true }),
  ).getByRole('button', {
    name: SHARED_COPY.action.openActions,
    exact: true,
  });
}

/** The delete item of an open list row menu. */
export function workListRowDeleteItem(page: Page): Locator {
  return page.getByRole('menuitem', { name: SHARED_COPY.action.delete, exact: true });
}

/** The expand button of a project row. */
export function expandProjectButton(row: Locator): Locator {
  return row.getByRole('button', { name: WORK_LIST_COPY.expandProject });
}

/** The first visible text of the parking or archive group. */
export function workListGroupText(page: Page, group: keyof typeof WORK_LIST_COPY.group): Locator {
  return visibleMatchingText(page, WORK_LIST_COPY.group[group]);
}

export function workListColumnHeader(page: Page, column: keyof typeof WORK_LIST_COPY.column): Locator {
  return workListSection(page).getByRole('columnheader', { name: WORK_LIST_COPY.column[column] });
}

/** The column checkbox of the per-user Aufträge column settings. */
export function workColumnSetting(page: Page, column: keyof typeof WORK_LIST_COPY.column): Locator {
  return page.getByRole('checkbox', { name: WORK_LIST_COPY.column[column], exact: true });
}

/** Saves the column settings and waits for their confirmation. */
export async function saveWorkColumnSettings(page: Page): Promise<void> {
  await page.getByRole('button', { name: WORK_LIST_COPY.columnSettings.save }).click();
  await expect(visibleText(page, WORK_LIST_COPY.columnSettings.saved)).toBeVisible();
}

// ---------------------------------------------------------------------------
// The creation dialog of /auftraege and of the other creation contexts.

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
  return page.getByRole('button', { name: SHARED_COPY.action.create, exact: true });
}

export function workCreateHeading(scope: Page | Locator): Locator {
  return scope.getByRole('heading', { name: WORK_CREATE_COPY.title });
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

// ---------------------------------------------------------------------------
// Projects: the job assignment dialog, schedule indicators and the menu.

const PROJECT_COPY = {
  addJobsTitle: 'Aufträge zum Projekt hinzufügen',
  jobPicker: 'Aufträge zuweisen',
  /** The picker's summary once it holds a selection (job-multi-select.tsx). */
  selectedJobs: { one: 'Auftrag', many: 'Aufträge' },
  deleteProject: 'Projekt löschen',
  scheduleIndicator: /Im Zeitplan|Leicht verzögert|Stark verzögert/,
} as const;

/** Texts of the job and project detail that specs assert. */
export const WORK_DETAIL_TEXT = {
  noProject: 'Keinem Projekt zugeordnet',
  projectHasNoJobs: 'Noch keine Aufträge in diesem Projekt.',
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

export function projectDeleteMenuItem(page: Page): Locator {
  return page.getByRole('menuitem', { name: PROJECT_COPY.deleteProject });
}

/** Project detail copy of its header actions and the dialogs they open. */
const PROJECT_DIALOG_COPY = {
  addJob: 'Auftrag hinzufügen',
  createJobTitle: 'Neuen Auftrag erstellen',
  editTitle: 'Projekt bearbeiten',
  deleteTitle: 'Projekt löschen?',
} as const;

/** The project header's button that creates a job inside the project. */
export function projectAddJobButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: PROJECT_DIALOG_COPY.addJob, exact: true });
}

export function projectCreateJobDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: PROJECT_DIALOG_COPY.createJobTitle, exact: true });
}

export function projectEditMenuItem(page: Page): Locator {
  return page.getByRole('menuitem', { name: SHARED_COPY.action.edit, exact: true });
}

export function projectEditDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: PROJECT_DIALOG_COPY.editTitle, exact: true });
}

/** The delete confirmation of a project, opened from the detail header or the list's row menu. */
export function projectDeleteConfirmation(page: Page): Locator {
  return page.getByRole('alertdialog', { name: PROJECT_DIALOG_COPY.deleteTitle, exact: true });
}

/** The „Zuweisen“ action of the project's job card, which adds existing jobs to the project. */
export function projectAssignJobsButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: SHARED_COPY.assignment.assign, exact: true });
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

// ---------------------------------------------------------------------------
// Handover review (P1-17): the section on the Übergabe page and the summary
// card on the work page.

const HANDOVER_COPY = {
  action: {
    saveDraft: 'Entwurf speichern',
    openPreview: 'Vorschau öffnen',
    release: 'Freigeben und übergeben',
    withdraw: 'Übergabe zurücknehmen',
    reopenForCorrection: 'Zur Korrektur in Ausführung geben',
  },
  field: {
    exceptionReason: 'Begründung der Ausnahme',
    withdrawReason: 'Grund für die Rücknahme',
    reopenReason: 'Ausführung erneut öffnen',
  },
  message: {
    draftSaved: 'Entwurf gespeichert.',
    previewCreated: 'Vorschau erstellt.',
    released: 'Übergabepaket freigegeben',
    withdrawn: 'Übergabe zurückgenommen.',
    reopened: 'Ausführung zur Korrektur geöffnet.',
  },
  text: {
    openReviewPoints: 'Offene Prüfpunkte',
    notAssessed: 'Nicht automatisch bewertet',
    executionMustBeComplete: 'Die Ausführung muss abgeschlossen sein',
    staleDraft: 'Die Übergabe wurde inzwischen geändert',
  },
  reviewLink: 'Übergabe prüfen',
} as const;

type HandoverAction = keyof typeof HANDOVER_COPY.action;
type HandoverField = keyof typeof HANDOVER_COPY.field;
type HandoverMessage = keyof typeof HANDOVER_COPY.message;
/** Section texts a spec checks with toContainText. */
export const HANDOVER_TEXT = HANDOVER_COPY.text;

export function handoverAction(section: Locator, action: HandoverAction): Locator {
  return section.getByRole('button', { name: HANDOVER_COPY.action[action] });
}

export function handoverField(section: Locator, field: HandoverField): Locator {
  return section.getByLabel(HANDOVER_COPY.field[field]);
}

/** The confirmation the section shows after an action; the longer sentences match by their start. */
export function handoverMessage(section: Locator, message: HandoverMessage): Locator {
  return section.getByText(HANDOVER_COPY.message[message]);
}

/** The package state as the product names it, for toContainText. */
export function handoverStateLabel(state: WorkHandoverPackageState | 'missing'): string {
  return WORK_HANDOVER_STATE_LABELS[state];
}

/** The release history heading with its count, for toContainText. */
export function handoverReleaseHistory(count: number): string {
  return `Freigabeverlauf (${count})`;
}

/** The link on the work page's handover summary that opens the review. */
export function handoverReviewLink(page: Page): Locator {
  return page.getByRole('main').getByRole('link', { name: HANDOVER_COPY.reviewLink, exact: true });
}

export async function selectAllHandoverSources(section: Locator): Promise<void> {
  await expect(section.getByRole('checkbox').first()).toBeAttached();
  const sourceCheckboxes = await section.getByRole('checkbox').all();
  for (const checkbox of sourceCheckboxes) {
    if (!(await checkbox.isChecked())) await checkbox.check();
  }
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
    await page.getByPlaceholder(SHARED_COPY.picker.searchProject).fill(options.projectNumber);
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
  await expect(visibleText(page, options.jobNumber, true)).toBeVisible();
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

export async function createAndPublishWorkTemplate(
  page: Page,
  options: {
    name: string;
    targetType: 'job' | 'project';
    firstItem: string;
    secondItem?: string;
    evidenceDescription?: string;
  },
): Promise<void> {
  await page.goto('/arbeitsvorlagen');
  await page
    .getByRole('button', { name: /Vorlage erstellen|Erste Vorlage erstellen/ })
    .first()
    .click();
  const createDialog = workTemplateCreateDialog(page);
  await createDialog.locator('#new-template-name').fill(options.name);
  if (options.targetType === 'project') {
    await createDialog.locator('#new-template-target').click();
    await workTemplateProjectTargetOption(page).click();
  }
  await createDialog.getByRole('button', { name: SHARED_COPY.action.create, exact: true }).click();
  await expect(createDialog).toHaveCount(0);

  const editor = workTemplateDraftEditor(page, 1);
  await expect(editor).toBeVisible();
  await workTemplateEditorAction(editor, 'addItem', { exact: true }).click();
  await workTemplateItemNames(editor).last().fill(options.firstItem);
  if (options.evidenceDescription) {
    await editor.getByRole('button', { name: 'Nachweis', exact: true }).click();
    await editor
      .getByLabel(INSTRUCTION_EDITOR_COPY.detailsField.evidenceDescription)
      .last()
      .fill(options.evidenceDescription);
  }
  if (options.secondItem) {
    await workTemplateEditorAction(editor, 'addItem', { exact: true }).click();
    const labels = workTemplateItemNames(editor);
    await labels.last().fill(options.secondItem);
    const secondCard = labels.last().locator('xpath=ancestor::*[@data-slot="card"][1]');
    await secondCard
      .getByRole('combobox', {
        name: `Verbindlichkeit für ${options.secondItem}`,
      })
      .click();
    await page.getByRole('option', { name: 'Optional', exact: true }).click();
    await toggleInSearchableMulti(
      page,
      secondCard.getByRole('combobox', {
        name: `Voraussetzungen für ${options.secondItem}`,
      }),
      [options.firstItem],
    );
  }
  await workTemplateEditorAction(editor, 'publish', { exact: true }).click();
  await expect(editor).toHaveCount(0);
}

// P1-13: the work template list and editor.
const TEMPLATE_COPY = {
  search: 'Arbeitsvorlagen suchen',
  open: 'Öffnen',
  create: 'Vorlage erstellen',
  createDialog: 'Arbeitsvorlage erstellen',
  /** The create dialog's required field. */
  createName: 'Name',
  projectTarget: 'Projekte',
  editorAction: {
    newVersion: 'Neue Version',
    publish: 'Veröffentlichen',
    addItem: 'Arbeitsschritt',
    addMaterial: 'Material',
    addCapability: 'Qualifikation',
    save: SHARED_COPY.action.save,
    close: SHARED_COPY.action.close,
  },
  itemField: {
    name: SHARED_COPY.field.name,
    group: 'Gruppe',
    notes: 'Hinweise',
    documentCategory: 'Dokumentkategorie',
  },
  itemAction: { delete: 'Arbeitsschritt löschen', moveDown: 'Arbeitsschritt nach unten' },
  evidenceExpected: 'Nachweis erwartet',
} as const;

export function workTemplateSearch(page: Page): Locator {
  return page.getByRole('textbox', { name: TEMPLATE_COPY.search });
}

/** The list's open button; the spec searches first so that exactly one template is listed. */
export function workTemplateOpenButton(page: Page): Locator {
  return page.getByRole('button', { name: TEMPLATE_COPY.open, exact: true });
}

/** The list's create button (not the empty state's „Erste Vorlage erstellen“). */
export function workTemplateCreateButton(page: Page): Locator {
  return page.getByRole('button', { name: TEMPLATE_COPY.create, exact: true });
}

export function workTemplateCreateDialog(page: Page): Locator {
  return page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: TEMPLATE_COPY.createDialog }),
  });
}

/** The create dialog's required name field. */
export function workTemplateCreateNameField(dialog: Locator): Locator {
  return dialog.getByRole('textbox', { name: TEMPLATE_COPY.createName, exact: true });
}

/** The create dialog's description field or target picker. */
export function workTemplateCreateField(dialog: Locator, field: 'description' | 'target'): Locator {
  return dialog.locator(`#new-template-${field}`);
}

/** The create dialog's submit. */
export function workTemplateCreateSubmit(dialog: Locator): Locator {
  return dialog.getByRole('button', { name: SHARED_COPY.action.create, exact: true });
}

/** The target option „Projekte“ of the create dialog. */
export function workTemplateProjectTargetOption(page: Page): Locator {
  return page.getByRole('option', { name: TEMPLATE_COPY.projectTarget, exact: true });
}

function draftVersionHeading(version: number): RegExp {
  return new RegExp(`Entwurf · Version ${version}`);
}

/** The editor of a template's draft in this version. */
export function workTemplateDraftEditor(page: Page, version: number): Locator {
  return page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: draftVersionHeading(version) }),
  });
}

export function workTemplateDraftHeading(editor: Locator, version: number): Locator {
  return editor.getByRole('heading', { name: draftVersionHeading(version) });
}

/** The editor of a published template, named by template and version. */
export function workTemplateEditor(page: Page, name: string, version: number): Locator {
  return page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: `${name} · Version ${version}`, exact: true }),
  });
}

export function workTemplateEditorAction(
  editor: Locator,
  action: keyof typeof TEMPLATE_COPY.editorAction,
  options: { exact?: boolean } = {},
): Locator {
  return editor.getByRole('button', {
    name: TEMPLATE_COPY.editorAction[action],
    ...(options.exact ? { exact: true } : {}),
  });
}

/** Every item name field of the editor, in item order. */
export function workTemplateItemNames(editor: Locator): Locator {
  return editor.getByLabel(TEMPLATE_COPY.itemField.name);
}

export function workTemplateItemField(item: Locator, field: keyof typeof TEMPLATE_COPY.itemField): Locator {
  return item.getByLabel(TEMPLATE_COPY.itemField[field]);
}

export function workTemplateItemAction(
  item: Locator,
  action: keyof typeof TEMPLATE_COPY.itemAction,
): Locator {
  return item.getByRole('button', { name: TEMPLATE_COPY.itemAction[action] });
}

/** The kind select of the item with this name. */
export function workTemplateItemKind(scope: Locator, itemName: string): Locator {
  return scope.getByRole('combobox', { name: `Art für ${itemName}` });
}

const TEMPLATE_ITEM_KIND_LABELS = { task: 'Aufgabe', checklist: 'Checkliste' } as const;

/** An option of an open item kind select. */
export function workTemplateItemKindOption(
  page: Page,
  kind: keyof typeof TEMPLATE_ITEM_KIND_LABELS,
): Locator {
  return page.getByRole('option', { name: TEMPLATE_ITEM_KIND_LABELS[kind], exact: true });
}

/** The prerequisite multi-select of the item with this name. */
export function workTemplateItemPrerequisites(scope: Locator, itemName: string): Locator {
  return scope.getByRole('combobox', { name: `Voraussetzungen für ${itemName}` });
}

/** The evidence expectation a checklist point shows for this description. */
export function instructionEvidenceExpectation(page: Page, description: string): Locator {
  return visibleText(page, `${TEMPLATE_COPY.evidenceExpected}: ${description}`);
}

// P1-16: employee work-pack actions. These keep the audit and Golden specs on
// business language while the shared components retain their own selectors.
export async function openFieldWorkPack(
  page: Page,
  jobNumber: string,
  projectNumber?: string,
): Promise<Locator> {
  const path = projectNumber
    ? `/auftraege/projekt/${encodeURIComponent(projectNumber)}/${encodeURIComponent(jobNumber)}`
    : `/auftraege/${encodeURIComponent(jobNumber)}`;
  await page.goto(path);
  // Scope to the active application surface. During an RSC navigation Next.js
  // may retain a hidden transition copy outside <main>; a document-wide test-id
  // lookup would then fail strict mode despite one user-visible work pack.
  const pack = page.getByRole('main').getByTestId('field-work-pack');
  await expect(pack).toBeVisible();
  await expect(pack.getByTestId('field-work-pack-overview')).toHaveAttribute('data-realtime-ready', 'true');
  return pack;
}

/**
 * The checklist row whose primary label is exactly this text. Dependency
 * summaries repeat a predecessor's text inside other rows, but never as the
 * whole text of an element.
 */
export function jobInstructionItem(page: Page, label: string): Locator {
  return confirmed(
    page
      .getByRole('main')
      .getByTestId('job-instruction-item')
      .filter({
        has: page.getByText(label, { exact: true }),
      }),
  );
}

/** The row's primary label. */
export function jobInstructionLabel(item: Locator, label: string): Locator {
  return item.getByText(label, { exact: true });
}

/** The prerequisite line a checklist point shows for its predecessor. */
export function instructionPrerequisite(scope: Locator, predecessor: string): Locator {
  return scope.getByText(instructionPrerequisiteText(predecessor), { exact: true });
}

/** The prerequisite line's text, for the text helpers. */
export function instructionPrerequisiteText(predecessor: string): string {
  return `Voraussetzung: ${predecessor}`;
}

/** The step's box while a press marks it done or open again: an open box marks it done. */
export function jobInstructionToggle(item: Locator, markAs: 'done' | 'open'): Locator {
  return item.getByRole('checkbox', { checked: markAs === 'open' });
}

export async function setInstructionCompletionOnJobPage(
  page: Page,
  label: string,
  completed: boolean,
): Promise<void> {
  const item = jobInstructionItem(page, label);
  const action = jobInstructionToggle(item, completed ? 'done' : 'open');
  await expect(action).toBeEnabled();
  await action.click();
  await expect(jobInstructionToggle(item, completed ? 'open' : 'done')).toBeEnabled();
}

export async function changeTimeOnWorkPack(page: Page, action: 'start' | 'stop' | 'switch'): Promise<void> {
  const pack = page.getByRole('main').getByTestId('field-work-pack');
  const label =
    action === 'start'
      ? 'Arbeitszeit starten'
      : action === 'stop'
        ? 'Arbeitszeit beenden'
        : 'Zu diesem Auftrag wechseln';
  await pack.getByRole('button', { name: label, exact: true }).click();
  const expected = action === 'stop' ? 'Arbeitszeit starten' : 'Arbeitszeit beenden';
  await expect(pack.getByRole('button', { name: label, exact: true })).toHaveCount(0);
  await expect(pack.getByRole('button', { name: expected, exact: true })).toBeVisible();
}

export async function reportOwnBlockerOnJobPage(page: Page, details: string): Promise<void> {
  const dialog = await addWorkBlocker(page, { reason: 'site_access', details });
  await expect(dialog).toHaveCount(0);
}

export async function resolveOwnBlockerOnJobPage(page: Page, reason: string): Promise<void> {
  const dialog = await confirmLifecycleReason(page, 'resolveBlocker', reason);
  await expect(dialog).toHaveCount(0);
}

export async function parkJobOnJobPage(
  page: Page,
  jobNumber: string,
  details: string,
  responsibleName: string,
  reviewDate: string,
): Promise<void> {
  await page.goto(`/auftraege/${encodeURIComponent(jobNumber)}`);
  const dialog = await parkWork(page, { reason: 'material', details, responsibleName, reviewDate });
  await expect(dialog).toHaveCount(0);
}

// ---------------------------------------------------------------------------
// Field work pack (P1-16): what the assigned field worker sees.

const FIELD_PACK_COPY = {
  heading: { beforeVisit: 'Vor dem Einsatz' },
  button: {
    copyAddress: 'Adresse kopieren',
    upload: 'Hochladen',
    handoverDocument: 'Übergabedokument',
  },
  link: {
    reviewOpenPoints: 'Offene Punkte prüfen',
    inventory: 'Inventar',
  },
  tabs: { order: 'Auftrag', details: 'Details', work: 'Arbeitsnachweis' },
  timeAction: /Arbeitszeit (starten|beenden)/,
} as const;

/**
 * Words of office, commercial and later-slice surfaces that a field work pack
 * never shows, grouped as the absence checks name them.
 */
const FIELD_PACK_ABSENT_TERMS = {
  billing: /Abrechenbar/,
  prices: /Abrechenbar|Einkaufspreis|Verkaufspreis|Marge/,
  valuation: /Abrechenbar|Bewertung|Einkaufspreis|Verkaufspreis/,
  offline: /offline/i,
  laterSlices:
    /\bGPS\b|\bGoogle Maps\b|\bNachricht senden\b|\bKundenpaket\b|\bRechnung\b|\bServicehistorie\b/i,
} as const;

/** Text in the pack that matches one group of office-only terms; the checks expect none. */
export function fieldPackAbsentTerms(pack: Locator, terms: keyof typeof FIELD_PACK_ABSENT_TERMS): Locator {
  return pack.getByText(FIELD_PACK_ABSENT_TERMS[terms]);
}

/** The customer package, a P1-17 office artefact, by its name, for absence checks on the pack. */
export const CUSTOMER_PACKAGE_TERM = 'Kundenpaket';

/** The pack's section headings in the order the first viewport shows them. */
export const FIELD_PACK_SECTION_ORDER = [
  FIELD_PACK_COPY.heading.beforeVisit,
  LIFECYCLE_COPY.header,
  'Arbeitsschritte',
  'Arbeitsnachweise',
] as const;

/** The pack's primary next action, whichever control the product makes primary. */
export function fieldPrimaryNextAction(pack: Locator): Locator {
  return pack.getByTestId('field-primary-next-action');
}

/**
 * The pencil on the pack's Einsatzort that proposes a corrected access; with
 * an open proposal its name ends in the state the badge shows.
 */
export function fieldPackSiteAccessButton(scope: Locator | Page, state?: 'open'): Locator {
  return state === 'open'
    ? scope.getByRole('button', { name: 'Zugang korrigieren (Hinweis beim Büro)', exact: true })
    : scope.getByRole('button', { name: /^Zugang korrigieren/ });
}

/** The field worker's access proposal form. */
export function fieldPackSiteAccessDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Zugang korrigieren' });
}

/** Sends the office a corrected access contact and access notes from the pack's Einsatzort. */
export async function proposeSiteAccessFromFieldPack(
  page: Page,
  pack: Locator,
  values: { contactName: string; accessNotes: string },
): Promise<void> {
  await fieldPackSiteAccessButton(pack).click();
  const dialog = fieldPackSiteAccessDialog(page);
  await dialog.getByLabel('Wer lässt dich rein?').fill(values.contactName);
  await dialog.getByLabel('Wie kommst du rein?').fill(values.accessNotes);
  await dialog.getByRole('button', { name: 'An Büro senden' }).click();
  await expect(dialog).toBeHidden();
  await expect(fieldPackSiteAccessButton(pack, 'open')).toBeVisible();
}

export function fieldPackTab(pack: Locator, tab: keyof typeof FIELD_PACK_COPY.tabs): Locator {
  return pack.getByRole('tab', { name: FIELD_PACK_COPY.tabs[tab], exact: true });
}

export function fieldPackButton(pack: Locator, button: keyof typeof FIELD_PACK_COPY.button): Locator {
  return pack.getByRole('button', { name: FIELD_PACK_COPY.button[button] });
}

export function fieldPackLink(pack: Locator, link: keyof typeof FIELD_PACK_COPY.link): Locator {
  return pack.getByRole('link', { name: FIELD_PACK_COPY.link[link] });
}

/** The pack's time button, whether it starts or ends the work time. */
export function fieldPackTimeAction(pack: Locator): Locator {
  return pack.getByRole('button', { name: FIELD_PACK_COPY.timeAction });
}

/** The phone link for this contact; pass the pack, or the page for the job page's contact. */
export function fieldPackCallLink(scope: Page | Locator, contactName: string): Locator {
  return scope.getByRole('link', { name: `${contactName} anrufen` });
}

/** The access note line of a job's site. */
export function siteAccessText(accessNotes: string): string {
  return `Zugang: ${accessNotes}`;
}

/** The empty state of a job's time card and the project's hour total. */
export const WORK_TIME_TEXT = {
  noJobTime: 'Noch keine Arbeitszeiten für diesen Auftrag erfasst.',
  projectTotalHours: 'Gesamtstunden (alle Aufträge)',
} as const;

/** The navigation link for an address that starts with this street. */
export function fieldPackNavigationLink(pack: Locator, street: string): Locator {
  return pack.getByRole('link', { name: new RegExp(`Navigation zu ${escapeRegExp(street)}`) });
}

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
