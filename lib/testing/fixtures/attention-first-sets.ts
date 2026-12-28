import { termFilter } from '@/lib/testing/postgrest-filter-fake';

// Stand-ins of the database function read_attention_first_sets for the tests of lib/attention.

type Row = Record<string, unknown>;

/** What read_attention_first_sets answers while nothing waits: for the office, or for a field worker nobody named. */
export function emptyAttentionSets(isOffice: boolean): Row {
  const person = {
    own_record_id: null,
    dispatch_recipients: [],
    vacation_decisions: [],
    sickness_reports: [],
    artifacts: [],
    due_defects: [],
    approvals: null,
  };
  if (!isOffice) return person;
  return {
    ...person,
    approvals: {
      time_entries_wait: false,
      time_corrections_wait: false,
      vacations_wait: false,
      handover_jobs: [],
      handover_projects: [],
      handover_candidates: [],
    },
    maintenance_lookahead_days: 14,
    requests: [],
    access_proposals: [],
    overdue_jobs: [],
    configured_due_maintenance: [],
    order_extras: [],
    ai_approvals: [],
    ai_memory_proposals: [],
    visit_reports: [],
    account_deletion_requests: [],
    field_sync_refusals: [],
    open_absences: { vacations: [], leaverWindows: [] },
    change_requests_wait: false,
    join_requests_wait: false,
    dispatch_challenges: [],
    parking_reviews: [],
    manager_user_ids: [],
    follow_ups: [],
    certification_ends: [],
  };
}

/** The dispatches a person has to acknowledge, as `list_pending_dispatch_recipients` answers them. */
function pendingRecipients(rows: (table: string) => Row[], employeeRecordId: unknown): Row[] {
  const isTheirs = (row: Row): boolean => row.employee_record_id === employeeRecordId;
  const currentRevisions = new Map(
    rows('planning_dispatches')
      .filter((dispatch) => dispatch.status === 'active')
      .map((dispatch) => [dispatch.id, dispatch.current_revision_id]),
  );
  // Oldest first, so the latest answer to a revision is the one that stays.
  const latestAnswers = new Map(
    rows('planning_dispatch_acknowledgements')
      .filter(isTheirs)
      .toSorted(
        (left, right) =>
          Date.parse(String(left.created_at)) - Date.parse(String(right.created_at)) ||
          String(left.id).localeCompare(String(right.id)),
      )
      .map((answer) => [answer.revision_id, answer.state]),
  );
  return rows('planning_dispatch_recipients').filter((recipient) => {
    const answer = latestAnswers.get(recipient.revision_id);
    return (
      isTheirs(recipient) &&
      currentRevisions.get(recipient.dispatch_id) === recipient.revision_id &&
      answer !== 'acknowledged' &&
      answer !== 'carried_forward'
    );
  });
}

/** The open projects with a finished job (`list_handover_candidate_projects`), and the states their jobs are in. */
function handoverCandidates(rows: (table: string) => Row[]): Row[] {
  const terminal = termFilter(
    'or(execution_state.in.(execution_complete,handed_over,cancelled),and(execution_state.is.null,status.eq.fertig))',
  );
  const jobsByProject = Map.groupBy(rows('jobs'), (job) => job.project_id);
  return rows('projects').flatMap((project) => {
    const jobs = jobsByProject.get(project.id) ?? [];
    return project.execution_state_override === null && jobs.some(terminal)
      ? [{ project_id: project.id, child_states: jobs }]
      : [];
  });
}

/** A vacation request with every column `read_open_absences` returns. */
export function vacationRow(row: Row): Row {
  return {
    day_portion: 'full',
    comment: null,
    requested_by: null,
    decided_by: null,
    decided_at: null,
    decision_comment: null,
    cancelled_by: null,
    cancelled_at: null,
    cancellation_reason: null,
    approved_days_by_year: null,
    updated_at: row.created_at,
    ...row,
  };
}

/** `read_open_absences`: whole vacation rows, and nobody has left. */
function openAbsences(rows: (table: string) => Row[], today: string) {
  const open = termFilter(`or(status.eq.pending,and(status.eq.approved,end_date.gte.${today}))`);
  return { vacations: rows('vacation_requests').filter(open).map(vacationRow), leaverWindows: [] };
}

/**
 * `read_attention_first_sets` from the rows of one organization. The sets of
 * overdue jobs, due maintenance, Nachträge, visit reports, certifications, account deletions, refused phone
 * work and WerkFlow KI changes stay empty here: supabase/tests/hot_read_volume.sql measures what the function reads, attention_pending_sets.sql
 * proves its answer.
 */
export function attentionSetsOf(rows: (table: string) => Row[], args: Row): Row {
  const isOffice = args.p_is_office === true;
  const today = String(args.p_today);
  const noticesFrom = String(args.p_notices_from);
  const where = (table: string, term: string): Row[] => rows(table).filter(termFilter(term));
  const ownRecord = rows('employee_records').find((row) => row.user_id === args.p_user_id)?.id;
  const current = new Set(
    rows('work_artifacts')
      .filter((row) => row.status !== 'voided')
      .map((row) => row.current_revision_id),
  );
  const person = {
    ...emptyAttentionSets(isOffice),
    own_record_id: ownRecord,
    dispatch_recipients: pendingRecipients(rows, ownRecord),
    vacation_decisions: where(
      'vacation_requests',
      `and(status.in.(approved,rejected,cancelled),or(decided_at.gte.${noticesFrom},cancelled_at.gte.${noticesFrom}))`,
    ).filter((row) => row.employee_record_id === ownRecord),
    sickness_reports: where('sickness_reports', `updated_at.gte.${noticesFrom}`).filter(
      (row) => isOffice || row.employee_record_id === ownRecord,
    ),
    artifacts: where('work_artifacts', 'status.in.(submitted,correction_requested)'),
    due_defects: where(
      'work_artifact_defect_details',
      `and(state.neq.resolved,due_date.lte.${today})`,
    ).filter((row) => current.has(row.revision_id)),
  };
  // Nobody named the field worker here, so they hold no approval.
  if (!isOffice) return person;
  const managers = rows('organization_members')
    .filter((member) => member.role !== 'employee')
    .map((member) => member.user_id);
  return {
    ...person,
    approvals: {
      time_entries_wait: where('time_entries', 'status.eq.pending').length > 0,
      time_corrections_wait: where('time_correction_requests', 'status.eq.submitted').length > 0,
      vacations_wait: where('vacation_requests', 'status.eq.pending').length > 0,
      handover_jobs: where(
        'jobs',
        'or(execution_state.eq.execution_complete,and(execution_state.is.null,status.eq.fertig))',
      ),
      handover_projects: where(
        'projects',
        'or(execution_state_override.eq.execution_complete,and(execution_state_override.is.null,status_override.eq.abgeschlossen))',
      ),
      handover_candidates: handoverCandidates(rows),
    },
    requests: where('client_requests', 'status.in.(offen,in_klaerung)').map((row) => ({
      ...row,
      callback_due_at: null,
      callback_overdue: false,
      owner_is_manager: managers.includes(row.assigned_to),
    })),
    access_proposals: where('site_access_proposals', 'status.eq.open'),
    open_absences: openAbsences(rows, today),
    change_requests_wait: where('entry_change_requests', 'status.eq.pending').length > 0,
    join_requests_wait: where('organization_join_requests', 'status.eq.pending').length > 0,
    dispatch_challenges: where(
      'planning_dispatch_acknowledgements',
      'and(state.eq.challenged,challenge_resolved_at.is.null)',
    ),
    parking_reviews: where('work_blockers', `and(state.eq.open,next_review_date.lte.${today})`),
    manager_user_ids: managers,
    follow_ups: where(
      'client_follow_ups',
      `and(status.eq.open,due_at.lte.${String(args.p_follow_ups_until)})`,
    ),
  };
}
