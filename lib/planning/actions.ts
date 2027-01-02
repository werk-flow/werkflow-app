'use server';

import type { ActionResult } from '@/lib/action-result';
import { EMPLOYMENT_COLUMNS, employmentDatesBetween, employmentOf } from '@/lib/personnel/employment';
import { authenticateAndAuthorize } from '@/lib/jobs/auth';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { addLocalDays, getBusinessTodayIso } from '@werkflow/domain/berlin';
import { loadPlanningCalendarEntries } from './calendar-entries';
import { preparePlanningCreation } from './creation';
import {
  expectedPeople,
  visitAssignments,
  resolveSelectedPlanningAssignments,
  type PlanningSelection,
} from './edit-assignments';
import {
  materializeOccurrenceEdit,
  planSeriesReschedule,
  seriesExtensionOccurrences,
  seriesReschedulePayload,
} from './edit-drafts';
import {
  assignmentAvailabilityInputSchema,
  createPlanningEntrySchema,
  planningDateWindowSchema,
  planningIdSchema,
  planningOccurrenceStatusSchema,
  planningRescheduleScopeSchema,
  seriesHorizonApprovalSchema,
  updatePlanningCalendarSchema,
  type ParsedPlanningCalendarInput,
} from './schemas';
import { loadRescheduleSeries, loadRescheduleVisit, loadSeriesExtensionSource } from './series-sources';
import { assessPlanningOccurrences, loadPlanningOptions, type PlanningAssessment } from './server';
import { rejectUnacknowledgedConflicts } from './conflict-acknowledgement';
import {
  planningOptionRequestSchema,
  type PlanningOptionRequest,
  type PlanningOptionResult,
} from './option-types';
import type {
  PlanningActionFailure,
  PlanningActionResult,
  PlanningAssignmentDraft,
  PlanningCalendarEntry,
} from './types';
import { logError } from '@/lib/logging';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { availabilityNote } from './availability';
import type { SavedOccurrence } from './occurrence-save-echo';

export async function getPlanningOptions(input: PlanningOptionRequest): Promise<PlanningOptionResult> {
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  const parsed = planningOptionRequestSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  if (parsed.data.organizationId !== auth.context.orgId)
    return { success: false, error: 'organization_changed' };
  return loadPlanningOptions(auth.context.orgId, parsed.data);
}

/**
 * The members the assignment picker marks on a date: left, not yet started,
 * or without app access. Only these facts leave the server, keyed by the
 * member's user id.
 */
export async function getAssignmentAvailability(
  rawInput: unknown,
): Promise<ActionResult<{ notes: Array<{ userId: string; note: string }> }>> {
  const parsed = assignmentAvailabilityInputSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  const localDate = parsed.data.localDate ?? getBusinessTodayIso();
  const { data, error } = await readCompleteRows(
    (from, to) =>
      createSupabaseAdminClient()
        .from('employee_records')
        .select(
          `id, user_id, ${EMPLOYMENT_COLUMNS}, personnel_access_lifecycles!personnel_access_lifecycles_employee_org_fkey(state, state_effective_at, scheduled_state, scheduled_for)`,
        )
        .eq('organization_id', auth.context.orgId)
        .not('user_id', 'is', null)
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (error) {
    logError('Failed to load assignment availability', error);
    return { success: false, error: 'load_failed' };
  }
  return {
    success: true,
    notes: data.flatMap((record) => {
      const { entryDate, exitDate } = employmentDatesBetween(employmentOf(record), localDate, localDate);
      const note = availabilityNote({ ...record, entry_date: entryDate, exit_date: exitDate }, localDate);
      return note && record.user_id ? [{ userId: record.user_id, note }] : [];
    }),
  };
}

export async function getPlanningEntries(
  rawFrom: string,
  rawTo: string,
): Promise<ActionResult<{ entries: PlanningCalendarEntry[] }>> {
  const dateWindow = planningDateWindowSchema.safeParse({ from: rawFrom, to: rawTo });
  if (!dateWindow.success) return { success: false as const, error: 'invalid_input' };
  const { from, to } = dateWindow.data;
  try {
    if (
      addLocalDays(from, 0) !== from ||
      addLocalDays(to, 0) !== to ||
      from > to ||
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 > 366
    ) {
      return { success: false as const, error: 'invalid_input' };
    }
  } catch {
    return { success: false as const, error: 'invalid_input' };
  }
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const entries = await loadPlanningCalendarEntries({
    orgId: auth.context.orgId,
    userId: auth.context.userId,
    isManager: auth.context.isManagerOrAbove,
    from,
    to,
  });
  return entries ? { success: true as const, entries } : { success: false as const, error: 'load_failed' };
}

export async function createPlanningEntry(rawInput: unknown): Promise<PlanningActionResult> {
  const parsed = createPlanningEntrySchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  if (!auth.context.isManagerOrAbove) {
    return { success: false, error: 'not_authorized' };
  }
  const input = parsed.data;
  const prepared = await preparePlanningCreation(input, auth.context.orgId);
  if (!prepared.success) return prepared;
  const admin = createSupabaseAdminClient();
  // unpaged-read: array-value — answers with one uuid[] of the saved visits; a series creates at most 730 at a time (lib/planning/recurrence.ts).
  const { data, error } = await admin.rpc(
    'create_planning_entry_materialized',
    rpcArgs('create_planning_entry_materialized', {
      p_actor_id: auth.context.userId,
      p_series: prepared.series,
      p_occurrences: prepared.occurrences,
      p_assignments: prepared.assignments,
      p_idempotency_key: input.idempotencyKey,
      ...assessmentArgs(prepared, input.overrideReason),
      p_organization_id: auth.context.orgId,
    }),
  );
  if (error) {
    if (error.message === 'planning_job_parked') return { success: false, error: 'planning_job_parked' };
    logError('Failed to create planning entry', error);
    return { success: false, error: 'create_failed' };
  }
  return { success: true, occurrenceIds: data ?? [] };
}

export async function extendPlanningSeriesHorizon(
  seriesId: string,
  rawApproval?: {
    assessmentFingerprint?: string | null;
    overrideReason?: string | null;
  },
): Promise<PlanningActionResult> {
  const parsedApproval = seriesHorizonApprovalSchema.safeParse(rawApproval);
  if (!planningIdSchema.safeParse(seriesId).success || !parsedApproval.success) {
    return { success: false, error: 'invalid_input' };
  }
  const approval = parsedApproval.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  if (!auth.context.isManagerOrAbove) {
    return { success: false, error: 'not_authorized' };
  }

  const admin = createSupabaseAdminClient();
  const source = await loadSeriesExtensionSource(admin, auth.context.orgId, seriesId);
  if (!source.success) return source;
  const { series, generatedThroughLocal, sourceOccurrence } = source;
  const occurrences = seriesExtensionOccurrences(source);
  const [first, ...rest] = occurrences;
  if (!first) return { success: true, occurrenceIds: [] };
  const assignments = visitAssignments(sourceOccurrence.assignments);
  const expectedSource = {
    id: sourceOccurrence.id,
    version: sourceOccurrence.version,
    ...expectedPeople(sourceOccurrence.assignments),
  };
  const assessed = await assessPlanningChange({
    orgId: auth.context.orgId,
    jobId: series.job_id,
    occurrences,
    assignments,
    excludeOccurrenceIds: [],
    overrideReason: approval?.overrideReason ?? null,
    assessmentFingerprint: approval?.assessmentFingerprint ?? null,
  });
  if (!assessed.success) return assessed;
  const { assessment } = assessed;

  // unpaged-read: array-value — answers with one uuid[] of the saved visits; a series creates at most 730 at a time (lib/planning/recurrence.ts).
  const { data, error } = await admin.rpc(
    'extend_planning_series_materialization',
    rpcArgs('extend_planning_series_materialization', {
      p_actor_id: auth.context.userId,
      p_series_id: series.id,
      p_expected_generated_through_local: generatedThroughLocal,
      p_occurrences: [{ ...first, expectedSource }, ...rest],
      p_assignments: occurrences.flatMap(({ originalStartLocal }) =>
        assignments.map((person) => ({
          ...person,
          occurrenceOriginalStartLocal: originalStartLocal,
        })),
      ),
      ...assessmentArgs(assessment, approval?.overrideReason),
      p_organization_id: auth.context.orgId,
    }),
  );
  if (error) {
    if (error.message === 'planning_job_parked') return { success: false, error: 'planning_job_parked' };
    logError('Failed to extend planning series horizon', error);
    return {
      success: false,
      error:
        error.message.includes('stale_planning_series') || error.message.includes('stale_planning_occurrence')
          ? 'stale_series'
          : 'extension_failed',
    };
  }
  return { success: true, occurrenceIds: data ?? [] };
}

export type UpdatePlanningCalendarInput = {
  plannedDate?: string;
  plannedTime?: string;
  estimatedDurationMinutes?: number | null;
  durationDays?: number;
  selectedUserIds?: string[];
  selectedEmployeeRecordIds?: string[];
  overrideReason?: string | null;
  assessmentFingerprint?: string | null;
  /** The visit as the user saw it when they made the change; a visit that differs by now refuses the save. */
  shown?: { version: number; employeeRecordIds: string[] };
};

/** The assessment a planning save records, with the manager's reason for its conflicts. */
function assessmentArgs(
  assessment: Omit<PlanningAssessment, 'conflicts' | 'assessmentFingerprint'>,
  overrideReason: string | null | undefined,
) {
  return {
    p_capacity_snapshot: assessment.capacitySnapshot,
    p_capacity_fingerprint: assessment.capacityFingerprint,
    p_qualification_snapshot: assessment.qualificationSnapshot,
    p_qualification_fingerprint: assessment.qualificationFingerprint,
    p_override_reason: overrideReason ?? null,
  };
}

/** The code of a refused visit or series save: a visit changed meanwhile, one that already started, or another failure. */
function occurrenceUpdateFailure(message: string): string {
  if (message.includes('stale_planning_occurrence')) return 'stale_occurrence';
  if (message.includes('started_planning_occurrence_immutable')) return 'started_occurrence';
  return 'update_failed';
}

function samePeople(left: string[], right: string[]): boolean {
  const people = new Set(left);
  const others = new Set(right);
  return people.size === others.size && [...people].every((person) => others.has(person));
}

/** The form sends the people even for a time change. Only a different crew replaces team assignments. */
function changedSelection(selected: PlanningSelection | null, expected: ReturnType<typeof expectedPeople>) {
  const ids = selected?.assignments.map((person) => person.employeeRecordId);
  return ids && !samePeople(ids, expected.expectedEmployeeRecordIds) ? selected : null;
}

const STALE = { success: false as const, error: 'stale_occurrence' };

/** Whether the visit differs from what the user saw. A team edit leaves its version, so its people count too. */
function visitChanged(
  shown: ParsedPlanningCalendarInput['shown'],
  version: number,
  { expectedEmployeeRecordIds }: ReturnType<typeof expectedPeople>,
): boolean {
  if (!shown) return false;
  return shown.version !== version || !samePeople(expectedEmployeeRecordIds, shown.employeeRecordIds);
}

/** Everyone assigned to the visit. */
function readVisitPeople(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  organizationId: string,
  occurrenceId: string,
) {
  return readCompleteRows(
    (from, to) =>
      admin
        .from('planning_occurrence_assignments')
        .select('id, employee_record_id, team_source_id')
        .eq('organization_id', organizationId)
        .eq('occurrence_id', occurrenceId)
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
}

export async function updatePlanningCalendarEntry(
  occurrenceId: string,
  rawInput: UpdatePlanningCalendarInput,
): Promise<({ success: true } & Omit<SavedOccurrence, 'occurrenceId'>) | PlanningActionFailure> {
  const parsed = updatePlanningCalendarSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false as const, error: 'invalid_input' };
  const input = parsed.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  if (!auth.context.isManagerOrAbove) {
    return { success: false as const, error: 'not_authorized' };
  }
  if (!planningIdSchema.safeParse(occurrenceId).success) {
    return { success: false as const, error: 'invalid_input' };
  }
  const admin = createSupabaseAdminClient();
  const { data: occurrence, error } = await admin
    .from('planning_occurrences')
    .select(
      'id, job_id, time_kind, start_at, end_at, start_date, end_date_exclusive, original_start_local, version',
    )
    .eq('id', occurrenceId)
    .eq('organization_id', auth.context.orgId)
    .maybeSingle();
  if (error) {
    logError('Failed to load planning occurrence for editing', error);
    return { success: false, error: 'load_failed' };
  }
  if (!occurrence) return { success: false, error: 'not_found' };
  // After the version, never beside it: people read before a newer version would pass its check and undo a change.
  const [{ data: currentAssignments, error: assignmentError }, selection] = await Promise.all([
    readVisitPeople(admin, auth.context.orgId, occurrenceId),
    resolveSelectedPlanningAssignments(admin, auth.context.orgId, input),
  ]);
  if (assignmentError) {
    logError('Failed to load occurrence assignments', assignmentError);
    return { success: false as const, error: 'load_failed' };
  }
  if (!selection.success) return selection;
  const expected = expectedPeople(currentAssignments);
  if (visitChanged(input.shown, occurrence.version, expected)) return STALE;
  const assignments =
    changedSelection(selection.selected, expected)?.assignments ?? visitAssignments(currentAssignments);

  const edit = materializeOccurrenceEdit(occurrence, input);
  if (!edit.success) return edit;
  const assessed = await assessPlanningChange({
    orgId: auth.context.orgId,
    jobId: occurrence.job_id,
    occurrences: [edit.materialized],
    assignments,
    records: selection.selected?.records,
    excludeOccurrenceId: occurrenceId,
    overrideReason: input.overrideReason ?? null,
    assessmentFingerprint: input.assessmentFingerprint ?? null,
  });
  if (!assessed.success) return assessed;
  const { assessment } = assessed;
  const { data: version, error: updateError } = await admin.rpc(
    'update_planning_occurrence',
    rpcArgs('update_planning_occurrence', {
      p_actor_id: auth.context.userId,
      p_occurrence_id: occurrenceId,
      p_expected_version: occurrence.version,
      p_occurrence: { ...edit.materialized, ...expected },
      p_assignments: assignments,
      ...assessmentArgs(assessment, input.overrideReason),
      p_organization_id: auth.context.orgId,
    }),
  );
  if (updateError) {
    logError('Failed to update planning occurrence', updateError);
    return { success: false as const, error: occurrenceUpdateFailure(updateError.message) };
  }
  // The rows the save replaced, for its echo (lib/planning/occurrence-save-echo.ts). A row added after this
  // read is missing here; its deletion notice then reads, which costs a read and never hides a change.
  const replacedAssignmentIds = currentAssignments.map((assignment) => assignment.id);
  return { success: true as const, version, jobId: occurrence.job_id, replacedAssignmentIds };
}

/** The assessment of a planning change, refused while it holds a conflict the manager has not acknowledged. */
async function assessPlanningChange({
  overrideReason,
  assessmentFingerprint,
  assignments = [],
  ...request
}: Omit<Parameters<typeof assessPlanningOccurrences>[0], 'assignments'> & {
  /** The direct assignments of a single visit; a series passes its own per visit instead. */
  assignments?: PlanningAssignmentDraft[];
  overrideReason: string | null;
  assessmentFingerprint: string | null;
}): Promise<{ success: true; assessment: PlanningAssessment } | PlanningActionFailure> {
  const assessment = await assessPlanningOccurrences({ ...request, assignments });
  if (!assessment) return { success: false as const, error: 'assessment_failed' };
  const conflictRejection = rejectUnacknowledgedConflicts(assessment, {
    overrideReason,
    assessmentFingerprint,
  });
  if (conflictRejection) return conflictRejection;
  return { success: true, assessment };
}

/** What a reschedule starts from: the visit, then its series. A refusal of `people` counts only after the plan's. */
async function loadRescheduleSource(
  admin: AdminClient,
  orgId: string,
  occurrenceId: string,
  request: ParsedPlanningCalendarInput,
) {
  const visit = await loadRescheduleVisit(admin, orgId, occurrenceId);
  if (!visit.success) return visit;
  // The form always sends the selection. If it matches what was shown, the shown check below
  // either confirms that selection or refuses it. Assess the actual crews in one read.
  const unchanged =
    request.selectedEmployeeRecordIds &&
    request.shown &&
    samePeople(request.selectedEmployeeRecordIds, request.shown.employeeRecordIds);
  const [source, people] = await Promise.all([
    loadRescheduleSeries(admin, orgId, visit),
    resolveSelectedPlanningAssignments(admin, orgId, unchanged ? {} : request),
  ]);
  if (!source.success) return source;
  const selected = source.lineageOccurrences.find((row) => row.id === occurrenceId);
  if (!selected || selected.version !== visit.selected.version) return STALE;
  return { ...visit, ...source, people, expected: expectedPeople(selected.assignments) };
}

export async function reschedulePlanningSeries(
  occurrenceId: string,
  rawScope: 'future' | 'series',
  rawInput: UpdatePlanningCalendarInput,
): Promise<PlanningActionResult> {
  const parsed = updatePlanningCalendarSchema.safeParse(rawInput);
  const parsedScope = planningRescheduleScopeSchema.safeParse(rawScope);
  if (!parsed.success || !parsedScope.success || !planningIdSchema.safeParse(occurrenceId).success) {
    return { success: false as const, error: 'invalid_input' };
  }
  const input = parsed.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  if (!auth.context.isManagerOrAbove) {
    return { success: false as const, error: 'not_authorized' };
  }
  const admin = createSupabaseAdminClient();
  const source = await loadRescheduleSource(admin, auth.context.orgId, occurrenceId, input);
  if (!source.success) return source;
  const { selected, people: resolution } = source;
  const plan = planSeriesReschedule({
    series: source.series,
    selected,
    selectedOriginalStartLocal: source.selectedOriginalStartLocal,
    lineageOccurrences: source.lineageOccurrences,
    scope: parsedScope.data,
    request: input,
    now: Date.now(),
    today: getBusinessTodayIso(),
  });
  if (!plan.success) return plan;
  if (!resolution.success) return resolution;
  if (visitChanged(input.shown, selected.version, source.expected)) return STALE;
  const replacement = changedSelection(resolution.selected, source.expected);
  const { occurrences, assignments, assignmentsByOriginalStartLocal } = seriesReschedulePayload(
    plan,
    selected.id,
    replacement?.assignments,
  );
  const assessed = await assessPlanningChange({
    orgId: auth.context.orgId,
    jobId: selected.job_id,
    occurrences: plan.generated,
    assignmentsByOriginalStartLocal,
    records: replacement?.records,
    excludeOccurrenceIds: plan.targets.map((target) => target.id),
    overrideReason: input.overrideReason ?? null,
    assessmentFingerprint: input.assessmentFingerprint ?? null,
  });
  if (!assessed.success) return assessed;
  const { assessment } = assessed;
  // unpaged-read: array-value — answers with one uuid[] of the saved visits; a series creates at most 730 at a time (lib/planning/recurrence.ts).
  const { data, error } = await admin.rpc(
    'reschedule_planning_series',
    rpcArgs('reschedule_planning_series', {
      p_actor_id: auth.context.userId,
      p_occurrence_id: occurrenceId,
      p_expected_version: selected.version,
      p_scope: parsedScope.data,
      p_series: {
        ...plan.draft,
        // A trailing exception occupies its slot even though this save does not write it.
        generatedThroughLocal: source.lineageOccurrences.at(-1)?.original_start_local ?? null,
        ...source.expected,
      },
      p_occurrences: occurrences,
      p_assignments: assignments,
      ...assessmentArgs(assessment, input.overrideReason),
      p_organization_id: auth.context.orgId,
    }),
  );
  if (error) {
    if (error.message === 'planning_job_parked') return { success: false, error: 'planning_job_parked' };
    logError('Failed to reschedule planning series', error);
    return { success: false as const, error: occurrenceUpdateFailure(error.message) };
  }
  return { success: true as const, occurrenceIds: data ?? [] };
}

export async function setPlanningOccurrenceStatus(
  occurrenceId: string,
  status: 'skipped' | 'cancelled',
  reason: string,
  shownVersion?: number,
): Promise<ActionResult<{ version: number }>> {
  const parsed = planningOccurrenceStatusSchema.safeParse({
    occurrenceId,
    status,
    reason,
    shownVersion,
  });
  if (!parsed.success) return { success: false as const, error: 'invalid_input' };
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  if (!auth.context.isManagerOrAbove) {
    return { success: false as const, error: 'not_authorized' };
  }
  const admin = createSupabaseAdminClient();
  const { data: occurrence, error } = await admin
    .from('planning_occurrences')
    .select('version')
    .eq('organization_id', auth.context.orgId)
    .eq('id', occurrenceId)
    .maybeSingle();
  if (error) {
    logError('Failed to load planning occurrence version', error);
    return { success: false, error: 'load_failed' };
  }
  if (!occurrence) return { success: false as const, error: 'not_found' };
  // Only the version: a change of the people alone does not stop a cancellation.
  if (parsed.data.shownVersion !== undefined && parsed.data.shownVersion !== occurrence.version) return STALE;
  const { data: version, error: updateError } = await admin.rpc('set_planning_occurrence_status', {
    p_organization_id: auth.context.orgId,
    p_actor_id: auth.context.userId,
    p_occurrence_id: occurrenceId,
    p_expected_version: occurrence.version,
    p_status: parsed.data.status,
    p_reason: parsed.data.reason,
  });
  if (updateError) {
    logError('Failed to change planning occurrence status', updateError);
    return { success: false as const, error: occurrenceUpdateFailure(updateError.message) };
  }
  return { success: true as const, version };
}
