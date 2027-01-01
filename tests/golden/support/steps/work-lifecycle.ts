// The work lifecycle card: state, transitions, readiness, blockers and dependencies.
import { expect, type Locator, type Page } from '@playwright/test';
import { workLifecycleErrorMessage } from '../../../../components/auftraege/lifecycle/work-lifecycle-messages';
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
import {
  confirmed,
  escapeRegExp,
  expectGone,
  selectFromSearchable,
  SHARED_COPY,
  typeIntoDatePickerById,
  visibleText,
} from './shared';

/**
 * Copy of the work lifecycle card and its dialogs that no pure product module owns. State names, transition
 * buttons, blocker reasons, dependency vocabulary and refusal sentences come
 * from their product owners instead.
 */
export const LIFECYCLE_COPY = {
  savingStatus: 'Arbeitsstand wird gespeichert',
  savedBanner: 'Arbeitsstand wurde aktualisiert.',
  header: 'Arbeitsstand',
  readiness: 'Einsatzbereitschaft',
  oneRequiredStepOpen: 'Ein erforderlicher Arbeitsschritt ist offen.',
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

/** The field card's line that one required checklist step is still open. */
export function lifecycleOneStepOpen(page: Page): Locator {
  return workLifecycleCard(page).getByText(LIFECYCLE_COPY.oneRequiredStepOpen).filter({ visible: true });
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
