/**
 * The client pre-check of every action the server can refuse (werkflow-design,
 * "Calendar canon", "History": never let a user start a change the server
 * will refuse). Each row pairs the server's refusal codes with the client
 * predicate that predicts them, the Server Actions that perform the change,
 * and the ways a view may carry the check: import the predicate or one of its
 * wrappers, receive one of the listed props from a parent that asked it, or
 * read one of the screened background kinds, whose reader keeps only what
 * the predicate allows. The server keeps its refusal as the backstop.
 * `lib/conventions/action-prechecks.test.ts` reads this table against the
 * views and the server code.
 */

/** A named export of a repository file, path relative to the root with its extension. */
export type ExportReference = { readonly module: string; readonly exportName: string };

/**
 * Where the server owns the rule: TypeScript guards that use the predicate
 * themselves, a SQL test that asserts every refusal code the database raises,
 * or a reviewed divergence where the client predicate only approximates the
 * server rule.
 */
type ServerRule =
  | { readonly kind: 'typescript'; readonly guards: readonly ExportReference[] }
  | { readonly kind: 'sql'; readonly test: string }
  | { readonly kind: 'reviewed'; readonly reason: string };

export type ActionPrecheck = {
  readonly kind: string;
  readonly serverCodes: readonly string[];
  readonly predicate: ExportReference;
  /** Functions that call the predicate or another wrapper of the row; importing one pairs a view too. */
  readonly wrappers: readonly ExportReference[];
  readonly actions: readonly ExportReference[];
  /** Background read kinds whose reader keeps only the items the predicate allows. */
  readonly screenedReads: readonly string[];
  /** Props a view receives from a parent that asked the predicate. */
  readonly props: readonly string[];
  /** Path prefixes of the views the row governs; app/, components/ and hooks/ when absent. */
  readonly views?: readonly string[];
  readonly server: ServerRule;
  /** Reviewed view files, each with the reason it needs no own check. */
  readonly exempt: Readonly<Record<string, string>>;
};

const PLANNING_ACTIONS = 'lib/planning/actions.ts';
const TIME_ENTRY_WRITES = 'lib/time-tracking/entry-write-actions.ts';
const TIME_REVIEWS = 'lib/time-tracking/review-actions.ts';
const CORRECTION_ACTIONS = 'lib/time-corrections/actions.ts';
const WORK_ARTIFACT_REVIEW = 'lib/work-artifacts/review-authority.ts';
const CLOSED_PERIOD_DATES = 'lib/time-tracking/closed-period-dates.ts';
const RESPONSIBILITY_PREDICATE: ExportReference = {
  module: 'lib/responsibilities/resolution.ts',
  exportName: 'canHolderApproveTarget',
};
const RESPONSIBILITY_GUARD: ExportReference = {
  module: 'lib/responsibilities/server.ts',
  exportName: 'authorizeResponsibilityForTarget',
};
const RESPONSIBILITY_BATCH_GUARD: ExportReference = {
  module: 'lib/responsibilities/server.ts',
  exportName: 'authorizeResponsibilityForTargets',
};
const CLOSED_PERIOD_PREDICATE: ExportReference = {
  module: CLOSED_PERIOD_DATES,
  exportName: 'isDateInClosedPeriod',
};
const CLOSED_ENTRY_WRAPPER: ExportReference = {
  module: CLOSED_PERIOD_DATES,
  exportName: 'isEntryInClosedPeriod',
};
/** The time entry form's plan: its date field error is the closed-period check. */
const MANUAL_ENTRY_PLAN_WRAPPER: ExportReference = {
  module: 'components/manual-entry-submission.ts',
  exportName: 'planManualEntrySubmission',
};

const LIFECYCLE_ACTIONS = 'lib/personnel/lifecycle-actions.ts';
const LIFECYCLE_STEPS = 'lib/personnel/lifecycle-steps.ts';
const LIFECYCLE_STEP_READS = 'lib/personnel/lifecycle-step-reads.ts';
const ACCESS_TRANSITION: ExportReference = {
  module: LIFECYCLE_ACTIONS,
  exportName: 'setPersonnelAccessTransition',
};
const EMPLOYMENT_TRANSITION: ExportReference = {
  module: LIFECYCLE_ACTIONS,
  exportName: 'setPersonnelEmploymentTransition',
};
/** The lifecycle view's loader computes the steps that fit with it; the dialogs offer only those. */
const LIFECYCLE_STEPS_WRAPPER: ExportReference = {
  module: LIFECYCLE_STEP_READS,
  exportName: 'lifecycleSteps',
};
const LIFECYCLE_TRANSITIONS_HOOK = 'components/mitarbeiter/use-personnel-lifecycle-transitions.ts';
const LIFECYCLE_STEPS_EXEMPTION =
  "Offers only the steps in the view's data.steps, which getPersonnelLifecycle computes with lifecycleSteps on the server, and drops a chosen step that no longer fits after a refresh.";

export const ACTION_PRECHECKS: readonly ActionPrecheck[] = [
  {
    kind: 'planning-occurrence-change',
    serverCodes: ['started_planning_occurrence_immutable', 'started_occurrence'],
    predicate: { module: 'lib/calendar/board.ts', exportName: 'isStartedOccurrence' },
    wrappers: [{ module: 'lib/calendar/refusal-checks.ts', exportName: 'checkOccurrenceMovable' }],
    actions: [
      { module: PLANNING_ACTIONS, exportName: 'updatePlanningCalendarEntry' },
      { module: PLANNING_ACTIONS, exportName: 'setPlanningOccurrenceStatus' },
    ],
    screenedReads: [],
    props: ['locked'],
    server: { kind: 'sql', test: 'supabase/tests/planning_occurrences.sql' },
    exempt: {
      'components/kalender/mutations/use-calendar-visit-writes.ts':
        'Writes only the drops and popover commands that checkOccurrenceMovable accepted on the board, day and month surfaces and in the entry popover.',
    },
  },
  {
    // A revision holds one customer decision and one signature: the dialog shows a recorded one instead of the form.
    kind: 'work-artifact-customer-decision',
    serverCodes: ['work_artifact_customer_decision_recorded'],
    predicate: { module: 'lib/work-artifacts/customer-decision.ts', exportName: 'recordedCustomerDecision' },
    wrappers: [],
    actions: [
      {
        module: 'lib/work-artifacts/customer-decision-actions.ts',
        exportName: 'recordWorkArtifactCustomerDecision',
      },
    ],
    screenedReads: [],
    props: [],
    server: { kind: 'sql', test: 'supabase/tests/work_artifact_customer_decisions.sql' },
    exempt: {},
  },
  {
    kind: 'work-lifecycle-transition',
    serverCodes: ['work_transition_not_allowed', 'work_transition_not_authorized'],
    predicate: { module: 'lib/work-lifecycle/types.ts', exportName: 'getAllowedWorkTransitions' },
    wrappers: [],
    actions: [{ module: 'lib/work-lifecycle/actions.ts', exportName: 'transitionWorkExecution' }],
    screenedReads: [],
    props: ['transitions'],
    server: { kind: 'sql', test: 'supabase/tests/work_execution_boundaries.sql' },
    exempt: {},
  },
  {
    kind: 'clock-transition',
    serverCodes: [
      'time_transition_already_open',
      'time_transition_not_open',
      'time_transition_break_mode_automatic',
    ],
    predicate: { module: 'lib/time-tracking/clock-actions.ts', exportName: 'deriveClockActions' },
    wrappers: [],
    actions: [{ module: 'lib/time-tracking/segment-actions.ts', exportName: 'transitionTimeActivity' }],
    screenedReads: [],
    props: [],
    server: { kind: 'sql', test: 'supabase/tests/p1_21_time_segments.sql' },
    exempt: {
      'components/clock-state-provider.tsx':
        'Runs the transition a consumer asks for: ClockActionList and the clock button offer only what deriveClockActions derives, and TimeActivityDialog starts or switches by the live clock state.',
    },
  },
  {
    kind: 'time-entry-edit',
    serverCodes: ['period_closed'],
    predicate: CLOSED_PERIOD_PREDICATE,
    wrappers: [
      CLOSED_ENTRY_WRAPPER,
      MANUAL_ENTRY_PLAN_WRAPPER,
      {
        module: 'components/kalender/entry-details-permissions.ts',
        exportName: 'getEntryDetailsPermissions',
      },
    ],
    actions: [
      { module: TIME_ENTRY_WRITES, exportName: 'addManualEntry' },
      { module: TIME_ENTRY_WRITES, exportName: 'updateEntry' },
      { module: TIME_ENTRY_WRITES, exportName: 'deleteEntry' },
      { module: TIME_ENTRY_WRITES, exportName: 'deleteEntriesBatch' },
      { module: 'lib/time-tracking/entry-block-actions.ts', exportName: 'saveEntryBlock' },
    ],
    screenedReads: [],
    props: [],
    server: {
      kind: 'typescript',
      guards: [
        { module: 'lib/time-tracking/closed-periods.ts', exportName: 'touchesClosedTimePeriod' },
        { module: 'lib/time-tracking/closed-periods.ts', exportName: 'entriesTouchClosedTimePeriod' },
      ],
    },
    exempt: {},
  },
  {
    kind: 'time-correction-submit',
    serverCodes: ['period_closed'],
    predicate: CLOSED_PERIOD_PREDICATE,
    wrappers: [CLOSED_ENTRY_WRAPPER, MANUAL_ENTRY_PLAN_WRAPPER],
    actions: [{ module: CORRECTION_ACTIONS, exportName: 'submitTimeCorrection' }],
    screenedReads: [],
    props: [],
    server: { kind: 'sql', test: 'supabase/tests/p1_23_time_accounts.sql' },
    exempt: {
      'components/manual-entry-past-day.ts':
        "Sends an employee's earlier-day time as a Zeitkorrektur only after use-manual-entry-form-submit.ts planned it with planManualEntrySubmission, whose date error is the closed-period check.",
    },
  },
  {
    kind: 'time-entry-approval',
    serverCodes: ['not_responsible', 'self_approval_not_allowed'],
    predicate: RESPONSIBILITY_PREDICATE,
    wrappers: [
      { module: 'lib/time-tracking/helpers.ts', exportName: 'canApproveEntries' },
      {
        module: 'components/kalender/entry-details-permissions.ts',
        exportName: 'getEntryDetailsPermissions',
      },
    ],
    actions: [{ module: TIME_REVIEWS, exportName: 'reviewEntries' }],
    screenedReads: ['pending-sessions'],
    props: ['canApprove'],
    server: { kind: 'typescript', guards: [RESPONSIBILITY_BATCH_GUARD] },
    exempt: {
      'components/kalender/entry-details-commands.ts':
        "Runs the review the entry details dialog offers only where getEntryDetailsPermissions allows it, which asks canApproveEntries with the caller's time_approval holder.",
    },
  },
  {
    kind: 'responsibility-approval',
    serverCodes: ['not_responsible', 'self_approval_not_allowed'],
    predicate: RESPONSIBILITY_PREDICATE,
    wrappers: [],
    actions: [
      { module: CORRECTION_ACTIONS, exportName: 'reviewTimeCorrection' },
      { module: CORRECTION_ACTIONS, exportName: 'reviewTimeCorrectionsBatch' },
      { module: 'lib/vacation/actions.ts', exportName: 'decideVacationRequest' },
      { module: 'lib/vacation/actions.ts', exportName: 'cancelApprovedVacationRequest' },
      { module: 'lib/time-accounts/decision-actions.ts', exportName: 'decideTimeAccountAdjustment' },
      { module: 'lib/time-accounts/decision-actions.ts', exportName: 'decidePeriodFinding' },
    ],
    screenedReads: [
      'time-correction-requests',
      'pending-vacation-for-approver',
      'decidable-approved-vacation',
    ],
    props: ['canApprove'],
    server: { kind: 'typescript', guards: [RESPONSIBILITY_GUARD] },
    exempt: {},
  },
  {
    kind: 'work-artifact-review',
    serverCodes: ['not_responsible', 'self_approval_not_allowed', 'work_artifact_author_not_active'],
    predicate: { module: WORK_ARTIFACT_REVIEW, exportName: 'canReviewArtifact' },
    wrappers: [],
    actions: [{ module: 'lib/work-artifacts/actions.ts', exportName: 'recordWorkArtifactAction' }],
    screenedReads: [],
    props: [],
    server: {
      kind: 'typescript',
      guards: [{ module: WORK_ARTIFACT_REVIEW, exportName: 'authorizeReviewer' }],
    },
    exempt: {
      'components/auftraege/artifacts/use-work-artifact-review-actions.ts':
        "Runs the review steps work-artifact-action-panel.tsx offers only where the detail's canReview, the server's canReviewArtifact, allows them (work-artifact-review.spec.ts).",
      'components/auftraege/artifacts/use-work-artifact-save.ts':
        'Sends only review_requested, the submit of a saved draft, which needs no reviewer.',
    },
  },
  {
    kind: 'calendar-block-correction',
    serverCodes: ['not_responsible'],
    predicate: RESPONSIBILITY_PREDICATE,
    wrappers: [
      { module: 'lib/time-tracking/helpers.ts', exportName: 'canApproveEntries' },
      { module: 'lib/calendar/day-row-status.ts', exportName: 'canManageBlock' },
    ],
    actions: [{ module: CORRECTION_ACTIONS, exportName: 'submitTimeCorrection' }],
    screenedReads: [],
    props: ['canManage'],
    views: ['components/kalender/'],
    server: { kind: 'typescript', guards: [RESPONSIBILITY_GUARD] },
    exempt: {
      'components/kalender/calendar-time-correction-dialog.tsx':
        'Opens only for a block drag, which the day and month views start only for a block canManageBlock allows.',
    },
  },
  {
    kind: 'job-schedule-edit',
    serverCodes: ['job_has_several_visits'],
    predicate: { module: 'lib/jobs/visit-schedule.ts', exportName: 'jobFormEditsSchedule' },
    wrappers: [{ module: 'components/auftraege/forms/edit-job-input.ts', exportName: 'buildEditJobInput' }],
    actions: [{ module: 'lib/jobs/actions.ts', exportName: 'updateJob' }],
    screenedReads: [],
    props: [],
    server: {
      kind: 'typescript',
      guards: [{ module: 'lib/jobs/job-detail-reads.ts', exportName: 'refuseScheduleOfSeveralVisits' }],
    },
    exempt: {
      'components/auftraege/forms/create-project-submission.ts':
        'Links the chosen jobs to the new project: the edit names projectId only, never a schedule column.',
      'components/auftraege/forms/use-edit-project-submit.ts':
        'Links and unlinks jobs of the edited project: the edit names projectId only, never a schedule column.',
      'components/auftraege/job-detail/job-detail-relation-dialogs.tsx':
        "Changes the job's customer or project: the edit names clientId or projectId only, never a schedule column.",
      'components/auftraege/project-detail/project-detail-dialogs.tsx':
        'Adds jobs to the project: the edit names projectId only, never a schedule column.',
      'components/kalender/mutations/use-calendar-visit-writes.ts':
        'Moves a job through updateJob only while it has no planning occurrence; a job with visits moves each visit through the planning actions.',
    },
  },
  {
    kind: 'personnel-access-transition',
    serverCodes: ['transition_not_allowed'],
    predicate: { module: LIFECYCLE_STEPS, exportName: 'allowedAccessSteps' },
    wrappers: [LIFECYCLE_STEPS_WRAPPER],
    actions: [ACCESS_TRANSITION],
    screenedReads: ['personnel-lifecycle'],
    props: [],
    server: {
      kind: 'typescript',
      guards: [{ module: LIFECYCLE_STEP_READS, exportName: 'refuseUnfitAccessStep' }],
    },
    exempt: { [LIFECYCLE_TRANSITIONS_HOOK]: LIFECYCLE_STEPS_EXEMPTION },
  },
  {
    kind: 'personnel-employment-transition',
    serverCodes: ['transition_not_allowed'],
    predicate: { module: LIFECYCLE_STEPS, exportName: 'allowedEmploymentSteps' },
    wrappers: [LIFECYCLE_STEPS_WRAPPER],
    actions: [EMPLOYMENT_TRANSITION],
    screenedReads: ['personnel-lifecycle'],
    props: [],
    server: {
      kind: 'typescript',
      guards: [{ module: LIFECYCLE_STEP_READS, exportName: 'refuseUnfitEmploymentStep' }],
    },
    exempt: { [LIFECYCLE_TRANSITIONS_HOOK]: LIFECYCLE_STEPS_EXEMPTION },
  },
  {
    // The dialog marks the date before the save: a step that acts at once takes no later date, a planned step only a later one.
    kind: 'personnel-employment-date',
    serverCodes: ['immediate_effective_date_required', 'future_effective_date_required'],
    predicate: { module: LIFECYCLE_STEPS, exportName: 'employmentDateRefusal' },
    wrappers: [],
    actions: [EMPLOYMENT_TRANSITION],
    screenedReads: [],
    props: [],
    server: { kind: 'sql', test: 'supabase/tests/p1_24_people_lifecycle.sql' },
    exempt: {},
  },
];
