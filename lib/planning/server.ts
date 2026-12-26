import 'server-only';
import {
  planningOptionsSchema,
  type PlanningOptionResult,
  type planningOptionRequestSchema,
} from './option-types';
import { logReadFailure } from '@/lib/data/read-request-cache';
import type { z } from '@/lib/zod';

import { getCachedOrganizationCalendar } from '@/lib/data/cached';
import { EMPLOYMENT_COLUMNS, type EmploymentInterval, employmentOf } from '@/lib/personnel/employment';
import { toWorkSchedule } from '@/lib/personnel/schedule';
import { toEmploymentCondition } from '@/lib/personnel/types';
import {
  resolveDailyTarget,
  type ApprovedAbsenceSpan,
  type DailyTarget,
  type OrganizationHolidayCalendar,
} from '@/lib/personnel/targets';
import type { AssignmentEvaluation } from '@/lib/qualifications/types';
import { loadActiveSicknessSpansByRecord } from '@/lib/sickness/server';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import type { Database, Json, Tables } from '@werkflow/database-types';
import { toJson } from '@/lib/supabase/json';
import { loadApprovedVacationSpansByRecord } from '@/lib/vacation/server';
import { loadSchoolDaySpansByRecord } from '@/lib/personnel/school-day-server';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { compareByCodePoint, fingerprintSnapshot } from './capacity';
import { accessEndDatesByRecord } from './availability';
import { readVisitsInPeriod } from './period-visits';
import {
  assignedOccurrenceRowsSchema,
  buildQualificationAssessmentRequests,
  collectAssessedOccurrenceDates,
  evaluateProposedCapacity,
  type AssignmentsForOccurrence,
} from './planned-load';
import { loadPlanningQualificationEvaluations } from './qualification-evaluations';
import type {
  CapacityEvaluation,
  MaterializedOccurrence,
  PlanningAssignmentDraft,
  PlanningConflict,
} from './types';

export type PlanningAssessment = {
  conflicts: PlanningConflict[];
  assessmentFingerprint: string;
  capacitySnapshot: Json;
  capacityFingerprint: string;
  qualificationSnapshot: Json;
  qualificationFingerprint: string;
};

export async function loadPlanningOptions(
  organizationId: string,
  input: z.output<typeof planningOptionRequestSchema>,
): Promise<PlanningOptionResult> {
  const { data, error } = await createSupabaseAdminClient().rpc('search_planning_options', {
    p_organization_id: organizationId,
    p_kind: input.kind,
    p_query: input.query,
    p_offset: input.offset,
    p_selected_ids: input.selectedIds,
    p_default_user_ids: input.defaultUserIds,
  });
  if (error) {
    logReadFailure('Failed to search planning options', { code: error.code });
    return { success: false, error: 'load_failed' };
  }
  const parsed = planningOptionsSchema.safeParse(data);
  if (!parsed.success) {
    logReadFailure('Unexpected planning options shape', {
      paths: parsed.error.issues.map((issue) => issue.path.join('.')),
    });
    return { success: false, error: 'load_failed' };
  }
  return { success: true, ...parsed.data };
}

export async function expandPlanningTeamsForDates(input: {
  admin: AdminClient;
  orgId: string;
  teamIds: string[];
  localDates: string[];
}): Promise<Map<string, PlanningAssignmentDraft[]> | null> {
  const uniqueDates = [...new Set(input.localDates)].sort();
  const result = new Map<string, PlanningAssignmentDraft[]>();
  const firstDate = uniqueDates[0];
  const lastDate = uniqueDates.at(-1);
  if (input.teamIds.length === 0 || !firstDate || !lastDate) return result;
  const { data, error } = await readInBatches(input.teamIds, (batch) =>
    readCompleteRows(
      (from, to) =>
        input.admin
          .from('team_memberships')
          .select('team_id, employee_record_id, valid_from, valid_until')
          .eq('organization_id', input.orgId)
          .in('team_id', [...batch])
          .lte('valid_from', lastDate)
          .or(`valid_until.is.null,valid_until.gte.${firstDate}`)
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (error) {
    logReadFailure('expandPlanningTeamsForDates: team memberships failed', {
      code: error.code,
      message: error.message,
    });
    return null;
  }
  for (const localDate of uniqueDates) {
    result.set(
      localDate,
      data
        .filter(
          (membership) =>
            membership.valid_from <= localDate &&
            (!membership.valid_until || localDate <= membership.valid_until),
        )
        .map((membership) => ({
          employeeRecordId: membership.employee_record_id,
          teamSourceId: membership.team_id,
        })),
    );
  }
  return result;
}

type PendingVacationRow = Pick<
  Tables<'vacation_requests'>,
  'employee_record_id' | 'start_date' | 'end_date' | 'day_portion'
>;

/** An employee record's id with the employment that bounds its targets. */
export type EmployedRecord = { id: string; employment: EmploymentInterval };

export type DailyTargetsByRecord = {
  /** Keyed by `${employeeRecordId}:${date}`. */
  targetByEmployeeDate: Map<string, DailyTarget>;
  pendingVacation: PendingVacationRow[];
};

/** What the daily targets are resolved from, beside each person's employment. */
type DailyTargetRows = {
  scheduleRows: Tables<'work_schedules'>[];
  conditionRows: Tables<'employment_conditions'>[];
  calendar: OrganizationHolidayCalendar;
  vacationSpans: Map<string, ApprovedAbsenceSpan[]>;
  sicknessSpans: Map<string, ApprovedAbsenceSpan[]>;
  schoolSpans: Map<string, ApprovedAbsenceSpan[]>;
  pendingVacation: PendingVacationRow[];
};

/** Each person's target on each date, keyed by `${employeeRecordId}:${date}`. */
function resolveTargetsByEmployeeDate(
  employees: readonly EmployedRecord[],
  dates: string[],
  rows: DailyTargetRows,
): Map<string, DailyTarget> {
  const { calendar, vacationSpans, sicknessSpans, schoolSpans } = rows;
  const schedulesByRecord = new Map<string, ReturnType<typeof toWorkSchedule>[]>();
  for (const row of rows.scheduleRows) {
    const schedule = toWorkSchedule(row);
    const schedules = schedulesByRecord.get(schedule.employeeRecordId) ?? [];
    schedules.push(schedule);
    schedulesByRecord.set(schedule.employeeRecordId, schedules);
  }
  const conditionsByRecord = new Map<string, ReturnType<typeof toEmploymentCondition>[]>();
  for (const row of rows.conditionRows) {
    const condition = toEmploymentCondition(row);
    const conditions = conditionsByRecord.get(condition.employeeRecordId) ?? [];
    conditions.push(condition);
    conditionsByRecord.set(condition.employeeRecordId, conditions);
  }
  const targetByEmployeeDate = new Map<string, DailyTarget>();
  for (const employee of employees) {
    const employeeRecordId = employee.id;
    for (const date of dates) {
      targetByEmployeeDate.set(
        `${employeeRecordId}:${date}`,
        resolveDailyTarget({
          dateIso: date,
          schedules: schedulesByRecord.get(employeeRecordId) ?? [],
          conditions: conditionsByRecord.get(employeeRecordId) ?? [],
          calendar,
          employment: employee.employment,
          absences: [
            ...(vacationSpans.get(employeeRecordId) ?? []),
            ...(sicknessSpans.get(employeeRecordId) ?? []),
            ...(schoolSpans.get(employeeRecordId) ?? []),
          ],
        }),
      );
    }
  }
  return targetByEmployeeDate;
}

/**
 * The per-person daily targets the planning assessment and the Plantafel read
 * share: schedules, employment conditions, holiday context, approved vacation,
 * sickness and Berufsschule spans, plus the pending vacation requests that
 * only warn.
 * One home, so a board cell and a planning warning can never disagree.
 */
export async function loadDailyTargetsByRecord(input: {
  admin: AdminClient;
  orgId: string;
  employees: readonly EmployedRecord[];
  /** Sorted ISO dates; the first and last bound every read. */
  dates: string[];
}): Promise<DailyTargetsByRecord | null> {
  const [windowStart, windowEnd] = [input.dates[0], input.dates.at(-1)];
  if (!windowStart || !windowEnd || input.employees.length === 0) {
    return { targetByEmployeeDate: new Map(), pendingVacation: [] };
  }
  const rows = await loadDailyTargetRows({
    admin: input.admin,
    orgId: input.orgId,
    employeeRecordIds: input.employees.map((employee) => employee.id),
    windowStart,
    windowEnd,
  });
  return (
    rows && {
      targetByEmployeeDate: resolveTargetsByEmployeeDate(input.employees, input.dates, rows),
      pendingVacation: rows.pendingVacation,
    }
  );
}

/**
 * The reads behind the daily targets. They need the people's ids only, so the
 * planning assessment starts them beside the people's records.
 */
async function loadDailyTargetRows(input: {
  admin: AdminClient;
  orgId: string;
  employeeRecordIds: string[];
  windowStart: string;
  windowEnd: string;
}): Promise<DailyTargetRows | null> {
  const { employeeRecordIds, windowStart, windowEnd } = input;
  // Id lists are organization-sized here (every row of the Plantafel); one
  // query per 100 ids keeps each request under the gateway's URL limit (about
  // 200 ids in one request answer 414 URI too long).
  const [schedulesResult, conditionsResult, calendar, vacationSpans, sicknessSpans, pendingVacationResult] =
    await Promise.all([
      readInBatches(employeeRecordIds, (ids) =>
        readCompleteRows(
          (from, to) =>
            input.admin
              .from('work_schedules')
              .select('*')
              .eq('organization_id', input.orgId)
              .in('employee_record_id', [...ids])
              // A version applies until the next one starts, so the one in force on the first day can be any age.
              .lte('valid_from', windowEnd)
              .order('id')
              .range(from, to),
          LIST_ROW_CAP,
        ),
      ),
      readInBatches(employeeRecordIds, (ids) =>
        readCompleteRows(
          (from, to) =>
            input.admin
              .from('employment_conditions')
              .select('*')
              .eq('organization_id', input.orgId)
              .in('employee_record_id', [...ids])
              // A later apprenticeship counts for the school days below: its start can be corrected after they were entered.
              .or(`valid_from.lte.${windowEnd},employment_type.eq.ausbildung`)
              .order('id')
              .range(from, to),
          LIST_ROW_CAP,
        ),
      ),
      getCachedOrganizationCalendar(input.orgId),
      loadApprovedVacationSpansByRecord(input.orgId, windowStart, windowEnd),
      loadActiveSicknessSpansByRecord(input.orgId, windowStart, windowEnd),
      readInBatches(employeeRecordIds, (ids) =>
        input.admin
          .from('vacation_requests')
          .select('employee_record_id, start_date, end_date, day_portion')
          .eq('organization_id', input.orgId)
          .eq('status', 'pending')
          .in('employee_record_id', [...ids])
          .lte('start_date', windowEnd)
          .gte('end_date', windowStart),
      ),
    ]);
  const failed = schedulesResult.error ?? conditionsResult.error ?? pendingVacationResult.error;
  if (failed) {
    logReadFailure('Failed to load daily targets', { code: 'code' in failed ? failed.code : 'unknown' });
    return null;
  }
  // The span readers log their own failure; a missing span map is not "no absence".
  if (!vacationSpans || !sicknessSpans) return null;
  // School days exist only for apprentices (addSchoolDay refuses anyone
  // without an Ausbildung condition), so a window without one reads none:
  // every board and planning check would otherwise pay one more request.
  const hasApprentice = conditionsResult.data.some((condition) => condition.employment_type === 'ausbildung');
  const schoolSpans = hasApprentice
    ? await loadSchoolDaySpansByRecord(input.orgId, windowStart, windowEnd)
    : new Map<string, ApprovedAbsenceSpan[]>();
  if (!schoolSpans) return null;
  return {
    scheduleRows: schedulesResult.data,
    conditionRows: conditionsResult.data,
    calendar,
    vacationSpans,
    sicknessSpans,
    schoolSpans,
    pendingVacation: pendingVacationResult.data,
  };
}

// Scheduled occurrences that already hold one of the assessed people, with those people only. The
// select is a string, so the rows are validated after the read.
const ASSIGNED_OCCURRENCE_SELECT: string =
  'id, time_kind, start_at, end_at, start_date, end_date_exclusive, assignments:planning_occurrence_assignments(employee_record_id, person:employee_records!inner(id))';

type ConflictEmployeeRecord = Pick<
  Database['public']['Tables']['employee_records']['Row'],
  'id' | 'user_id' | 'first_name' | 'last_name'
>;

function planningAssessmentReadFailed(read: string, error: { message: string; code?: string }): null {
  logReadFailure(`assessPlanningOccurrences: ${read} failed`, {
    code: error.code ?? 'unknown',
    message: error.message,
  });
  return null;
}

async function emptyPlanningAssessment(): Promise<PlanningAssessment> {
  const capacitySnapshot = { employeeDays: [], conflicts: [] };
  const qualificationSnapshot = { evaluations: [] };
  const capacityFingerprint = await fingerprintSnapshot(capacitySnapshot);
  const qualificationFingerprint = await fingerprintSnapshot(qualificationSnapshot);
  return {
    conflicts: [],
    assessmentFingerprint: await fingerprintSnapshot({
      capacityFingerprint,
      qualificationFingerprint,
    }),
    capacitySnapshot: toJson(capacitySnapshot),
    capacityFingerprint,
    qualificationSnapshot: toJson(qualificationSnapshot),
    qualificationFingerprint,
  };
}

/** What the assessment reads of each person's record. */
export const ASSESSED_RECORD_SELECT =
  `id, user_id, first_name, last_name, ${EMPLOYMENT_COLUMNS}, personnel_access_lifecycles!personnel_access_lifecycles_employee_org_fkey(state, state_effective_at, scheduled_state, scheduled_for)` as const;
export type AssessedRecord = NonNullable<Awaited<ReturnType<typeof loadAssessedRecords>>>[number];

/** The assessed people's records; null when one is missing or the read failed. */
async function loadAssessedRecords(admin: AdminClient, orgId: string, employeeRecordIds: string[]) {
  const { data, error } = await readInBatches(employeeRecordIds, (batch) =>
    admin
      .from('employee_records')
      .select(ASSESSED_RECORD_SELECT)
      .eq('organization_id', orgId)
      .in('id', [...batch]),
  );
  if (error) return planningAssessmentReadFailed('employee records', error);
  if (data.length !== employeeRecordIds.length) {
    return planningAssessmentReadFailed('employee records', {
      code: 'employee_not_found',
      message: 'An assigned employee record is missing.',
    });
  }
  return data;
}

/**
 * The profile name of each assessed person with a login, by user id: a
 * member's name stands on the profile, as the planning pickers show it.
 */
async function loadProfileNames(
  admin: AdminClient,
  records: ConflictEmployeeRecord[],
): Promise<Map<string, string> | null> {
  const userIds = records.flatMap((record) => (record.user_id ? [record.user_id] : []));
  const profiles = await readInBatches(userIds, (batch) =>
    admin
      .from('profiles')
      .select('id, first_name, last_name')
      .in('id', [...batch]),
  );
  if (profiles.error) return planningAssessmentReadFailed('profiles', profiles.error);
  return new Map(
    profiles.data.map((profile) => [
      profile.id,
      [profile.first_name, profile.last_name].filter(Boolean).join(' '),
    ]),
  );
}

/** The scheduled occurrences that already hold one of the assessed people inside the assessed dates. */
async function loadAssignedOccurrences(input: {
  admin: AdminClient;
  orgId: string;
  employeeRecordIds: string[];
  windowStart: string;
  windowEnd: string;
}) {
  const { data, error } = await readInBatches(input.employeeRecordIds, (batch) =>
    readVisitsInPeriod<unknown, { message: string }>(
      input.admin,
      { orgId: input.orgId, periods: [{ from: input.windowStart, to: input.windowEnd }], people: batch },
      (visits, from, to) =>
        visits
          .select(ASSIGNED_OCCURRENCE_SELECT)
          .in('assignments.person.id', [...batch])
          .eq('status', 'scheduled')
          .order('id')
          .range(from, to),
    ),
  );
  if (error) return planningAssessmentReadFailed('existing occurrences', error);
  const parsed = assignedOccurrenceRowsSchema.safeParse(data);
  if (!parsed.success) {
    return planningAssessmentReadFailed('existing occurrences', {
      code: 'unexpected_shape',
      message: 'Rows did not match the expected shape.',
    });
  }
  return parsed.data;
}

/**
 * Everything one assessment reads. Four chains run side by side, each at most
 * two waits long, and share their rows: the people with their profiles, the
 * daily targets, the visits already planned, and the job's qualifications.
 * Null when any of them could not be read.
 */
async function loadAssessmentContext(input: {
  orgId: string;
  jobId: string | null;
  employeeRecordIds: string[];
  records: AssessedRecord[] | undefined;
  windowStart: string;
  windowEnd: string;
  assessments: ReturnType<typeof buildQualificationAssessmentRequests>;
}) {
  const admin = createSupabaseAdminClient();
  const recordsRead = input.records
    ? Promise.resolve(input.records)
    : loadAssessedRecords(admin, input.orgId, input.employeeRecordIds);
  const profileNamesRead = recordsRead.then((records) => records && loadProfileNames(admin, records));
  // An unreadable holiday calendar throws; people who cannot be read are the refusal before it.
  const targetRowsRead = loadDailyTargetRows({ ...input, admin }).catch(async (error: unknown) => {
    if (!(await recordsRead)) return null;
    throw error;
  });
  const [records, profileNames, targetRows, existingRows, evaluations] = await Promise.all([
    recordsRead,
    profileNamesRead,
    targetRowsRead,
    loadAssignedOccurrences({ ...input, admin }),
    loadPlanningQualificationEvaluations({
      admin,
      orgId: input.orgId,
      jobId: input.jobId,
      assessments: input.assessments,
      people: { records: recordsRead, profileNames: profileNamesRead, targetRows: targetRowsRead },
    }),
  ]);
  if (!records || !profileNames || !targetRows || !existingRows || !evaluations) return null;
  return { records, profileNames, targetRows, existingRows, evaluations };
}

/** Fingerprints the capacity and qualification snapshots, then names the people the warnings concern. */
async function finishPlanningAssessment(input: {
  capacity: CapacityEvaluation;
  evaluations: AssignmentEvaluation[];
  records: ConflictEmployeeRecord[];
  profileNames: ReadonlyMap<string, string>;
}): Promise<PlanningAssessment> {
  const { capacity, evaluations } = input;
  const qualificationConflicts: PlanningConflict[] = evaluations
    .filter((evaluation) => evaluation.requiresOverride)
    .map((evaluation) => ({
      kind: 'qualification',
      severity: 'warning',
      employeeRecordId: null,
      localDate: evaluation.assessedForDate,
      message: 'Die Qualifikationsanforderungen des Auftrags sind nicht vollständig abgedeckt.',
      details: { fingerprint: evaluation.fingerprint },
    }));
  const capacitySnapshot = {
    employeeDays: capacity.employeeDays,
    conflicts: capacity.conflicts,
  };
  const qualificationSnapshot = { evaluations };
  const capacityFingerprint = await fingerprintSnapshot(capacitySnapshot);
  const qualificationFingerprint = await fingerprintSnapshot(qualificationSnapshot);
  // Warnings must explain the affected person, not only the date. The name is
  // attached AFTER fingerprinting so snapshots and fingerprints stay
  // name-independent (a later rename never invalidates a stored assessment).
  const nameByRecordId = new Map(
    input.records.map((record) => {
      const profileName = record.user_id ? input.profileNames.get(record.user_id)?.trim() : null;
      const recordName = [record.first_name, record.last_name].filter(Boolean).join(' ').trim();
      return [record.id, profileName || recordName || null];
    }),
  );
  const withEmployeeName = (conflict: PlanningConflict): PlanningConflict => ({
    ...conflict,
    employeeName: conflict.employeeRecordId ? (nameByRecordId.get(conflict.employeeRecordId) ?? null) : null,
  });
  return {
    conflicts: [...capacity.conflicts, ...qualificationConflicts].map(withEmployeeName),
    assessmentFingerprint: await fingerprintSnapshot({
      capacityFingerprint,
      qualificationFingerprint,
    }),
    capacitySnapshot: toJson(capacitySnapshot),
    capacityFingerprint,
    qualificationSnapshot: toJson(qualificationSnapshot),
    qualificationFingerprint,
  };
}

export async function assessPlanningOccurrences(input: {
  orgId: string;
  jobId: string | null;
  occurrences: MaterializedOccurrence[];
  assignments: PlanningAssignmentDraft[];
  assignmentsByOriginalStartLocal?: ReadonlyMap<string, PlanningAssignmentDraft[]>;
  /** The records of exactly these people, when the action has read them already. */
  records?: AssessedRecord[] | undefined;
  excludeOccurrenceId?: string;
  excludeOccurrenceIds?: string[];
}): Promise<PlanningAssessment | null> {
  // The fingerprint follows the order of the visits and people, and callers
  // read them from the database without a fixed order. Sorted, a confirmation
  // that re-assesses the same plan matches the assessment the manager saw.
  const occurrences = [...input.occurrences].sort((left, right) =>
    compareByCodePoint(left.originalStartLocal, right.originalStartLocal),
  );
  const assignmentsFor: AssignmentsForOccurrence = (occurrence) =>
    [
      ...new Map(
        (input.assignmentsByOriginalStartLocal
          ? (input.assignmentsByOriginalStartLocal.get(occurrence.originalStartLocal) ?? [])
          : input.assignments
        ).map((assignment) => [assignment.employeeRecordId, assignment]),
      ).values(),
    ].sort((left, right) => compareByCodePoint(left.employeeRecordId, right.employeeRecordId));
  const employeeRecordIds = [
    ...new Set(
      occurrences.flatMap((occurrence) =>
        assignmentsFor(occurrence).map((assignment) => assignment.employeeRecordId),
      ),
    ),
  ].sort();
  const occurrenceDates = collectAssessedOccurrenceDates(occurrences);
  const uniqueDates = [...new Set(occurrenceDates)].sort();
  const [windowStart, windowEnd] = [uniqueDates[0], uniqueDates.at(-1)];
  if (!windowStart || !windowEnd || employeeRecordIds.length === 0) {
    return emptyPlanningAssessment();
  }

  const context = await loadAssessmentContext({
    orgId: input.orgId,
    jobId: input.jobId,
    employeeRecordIds,
    records: input.records,
    windowStart,
    windowEnd,
    assessments: buildQualificationAssessmentRequests(occurrences, assignmentsFor),
  });
  if (!context) return null;
  const { records, targetRows } = context;
  const capacity = evaluateProposedCapacity({
    occurrences,
    assignmentsFor,
    existingRows: context.existingRows,
    excludedOccurrenceIds: new Set([
      ...(input.excludeOccurrenceId ? [input.excludeOccurrenceId] : []),
      ...(input.excludeOccurrenceIds ?? []),
    ]),
    employeeRecordIds,
    uniqueDates,
    targets: {
      targetByEmployeeDate: resolveTargetsByEmployeeDate(
        records.map((record) => ({ id: record.id, employment: employmentOf(record) })),
        uniqueDates,
        targetRows,
      ),
      pendingVacation: targetRows.pendingVacation,
    },
    accessEndDateByRecord: accessEndDatesByRecord(records),
  });
  return finishPlanningAssessment({ ...context, capacity });
}
