import 'server-only';
import { logReadFailure, memoizeRequestRead } from '@/lib/data/read-request-cache';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { getCachedOrganizationCalendar } from '@/lib/data/cached';
import { EMPLOYMENT_COLUMNS, employmentOf, type EmploymentRow } from '@/lib/personnel/employment';
import { toEmploymentCondition } from '@/lib/personnel/types';
import { toWorkSchedule } from '@/lib/personnel/schedule';
import type { ApprovedAbsenceSpan } from '@/lib/personnel/targets';
import {
  computeVacationBalance,
  countVacationDaysByYear,
  type VacationBalance,
  type VacationCountingContext,
} from './balance';
import { toVacationDayPortion, toVacationRequest, type VacationRequest } from './types';
import { logError } from '@/lib/logging';
import type { Tables } from '@werkflow/database-types';
import { z } from '@/lib/zod';

// Server-only shared loaders for the vacation domain. Server actions and the
// target loaders consume these; nothing here performs authorization — callers
// resolve their own authority first.

const vacationRowSchema = z.object({
  approved_days_by_year: z.json().nullable(),
  cancellation_reason: z.string().nullable(),
  cancelled_at: z.string().nullable(),
  cancelled_by: z.string().nullable(),
  comment: z.string().nullable(),
  created_at: z.string(),
  day_portion: z.string(),
  decided_at: z.string().nullable(),
  decided_by: z.string().nullable(),
  decision_comment: z.string().nullable(),
  employee_record_id: z.string(),
  end_date: z.string(),
  id: z.string(),
  organization_id: z.string(),
  requested_by: z.string().nullable(),
  start_date: z.string(),
  status: z.string(),
  updated_at: z.string(),
}) satisfies z.ZodType<Tables<'vacation_requests'>>;
export const openAbsencesSchema = z.object({
  vacations: z.array(vacationRowSchema),
  /** Each person who left with a visit still ahead, from the day after their exit. */
  leaverWindows: z.array(z.object({ employeeRecordId: z.string(), from: z.string() })),
});
export type OpenAbsences = z.infer<typeof openAbsencesSchema>;

/**
 * The organization's open absences, read once per request in one call
 * (public.read_open_absences): the pending vacation requests the approvers
 * decide and the approved ones ending on `today` or later, by start date,
 * and the people who left with a visit still ahead, whose planned visits the
 * planners replan. Outside a GET read scope every call reads fresh, so an
 * action sees its own writes. More open requests than a list may hold fail
 * the read, as a paged list's overflow does.
 */
export const readOpenAbsences = memoizeRequestRead(
  async (
    organizationId: string,
    today: string,
  ): Promise<
    { data: OpenAbsences; error: null } | { data: null; error: { code?: string; message: string } }
  > => {
    const { data, error } = await createSupabaseAdminClient().rpc('read_open_absences', {
      p_organization_id: organizationId,
      p_today: today,
    });
    if (error) return { data: null, error };
    const parsed = openAbsencesSchema.safeParse(data);
    if (!parsed.success)
      return { data: null, error: { code: 'unexpected_shape', message: 'unexpected_shape' } };
    if (parsed.data.vacations.length > LIST_ROW_CAP) {
      return { data: null, error: { code: 'row_overflow', message: 'row_overflow' } };
    }
    return { data: parsed.data, error: null };
  },
  { outsideRequest: 'fresh' },
);

/** The record fields vacation counting reads, loaded with the record the caller already reads. */
export type VacationCountingRecord = { id: string } & EmploymentRow;
export const VACATION_COUNTING_RECORD_COLUMNS = `id, ${EMPLOYMENT_COLUMNS}` as const;

/**
 * The counting context (schedules, conditions, holiday calendar, entry and
 * exit dates) for one employee record — the same inputs `resolveDailyTarget`
 * uses, so vacation-day counting can never drift from the target truth.
 */
export async function loadVacationCountingContext(
  organizationId: string,
  record: VacationCountingRecord,
): Promise<VacationCountingContext | null> {
  const contextFor = await loadCountingContexts(organizationId, [record.id]);
  return contextFor?.(record) ?? null;
}

// The history limit belongs to each person. A page may contain several people's rows.
function readCountingBatch<Row extends { employee_record_id: string }>(
  batch: readonly string[],
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: Row[] | null; error: { code: string; message: string } | null }>,
) {
  const counts = new Map<string, number>();
  return readCompleteRows(async (from, to) => {
    const result = await page(from, to);
    for (const { employee_record_id: id } of result.data ?? []) {
      const count = (counts.get(id) ?? 0) + 1;
      if (count > LIST_ROW_CAP)
        return {
          data: null,
          error: { code: 'row_overflow', message: 'Employee history exceeded its row limit.' },
        };
      counts.set(id, count);
    }
    return result;
  }, batch.length * LIST_ROW_CAP);
}

async function loadCountingContexts(organizationId: string, ids: string[]) {
  const admin = createSupabaseAdminClient();
  const [schedulesResult, conditionsResult, calendar] = await Promise.all([
    readInBatches(ids, (batch) =>
      readCountingBatch(batch, (from, to) =>
        admin
          .from('work_schedules')
          .select('*')
          .eq('organization_id', organizationId)
          .in('employee_record_id', [...batch])
          .order('id')
          .range(from, to),
      ),
    ),
    readInBatches(ids, (batch) =>
      readCountingBatch(batch, (from, to) =>
        admin
          .from('employment_conditions')
          .select('*')
          .eq('organization_id', organizationId)
          .in('employee_record_id', [...batch])
          .order('id')
          .range(from, to),
      ),
    ),
    getCachedOrganizationCalendar(organizationId),
  ]);

  if (schedulesResult.error || conditionsResult.error) {
    logReadFailure(
      'Failed to load vacation counting context:',
      schedulesResult.error ?? conditionsResult.error,
    );
    return null;
  }

  const schedules = Map.groupBy(schedulesResult.data.map(toWorkSchedule), (row) => row.employeeRecordId);
  const conditions = Map.groupBy(
    conditionsResult.data.map(toEmploymentCondition),
    (row) => row.employeeRecordId,
  );
  return (record: VacationCountingRecord): VacationCountingContext => ({
    schedules: schedules.get(record.id) ?? [],
    conditions: conditions.get(record.id) ?? [],
    calendar,
    employment: employmentOf(record),
  });
}

/** Newest first for the person's overview. The queue only needs requests overlapping its balance years. */
export async function loadVacationRequests(
  organizationId: string,
  recordIds: string[],
  years?: { from: number; to: number },
): Promise<VacationRequest[] | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await readInBatches(recordIds, (batch) =>
    readCountingBatch(batch, (from, to) => {
      const recordQuery = admin
        .from('vacation_requests')
        .select('*')
        .eq('organization_id', organizationId)
        .in('employee_record_id', [...batch]);
      // The person's overview keeps every status. Only pending and approved days affect a balance.
      if (years)
        recordQuery
          .in('status', ['pending', 'approved'])
          .lte('start_date', `${years.to}-12-31`)
          .gte('end_date', `${years.from}-01-01`);
      return recordQuery.order('start_date', { ascending: false }).order('id').range(from, to);
    }),
  );

  if (error) {
    logError('Failed to load vacation requests:', error);
    return null;
  }
  return data.map(toVacationRequest);
}

export type RecordVacationCounting = {
  context: VacationCountingContext;
  /** The request's consumed days, counted once per request. */
  totalDaysOf: (request: VacationRequest) => number;
  /** The balance of one year, computed once per year. */
  balanceFor: (year: number) => VacationBalance;
};

export async function loadVacationCounting(
  organizationId: string,
  records: VacationCountingRecord[],
  pendingRows: ReadonlyArray<{ start_date: string }>,
): Promise<Map<string, RecordVacationCounting> | null> {
  if (!records.length) return new Map();
  // Each card shows the balance of its start year, even when it ends in the next year.
  const years = pendingRows.map((row) => Number(row.start_date.slice(0, 4)));
  const ids = records.map((record) => record.id);
  const [contextFor, requests] = await Promise.all([
    loadCountingContexts(organizationId, ids),
    loadVacationRequests(organizationId, ids, { from: Math.min(...years), to: Math.max(...years) }),
  ]);
  if (!contextFor || !requests) return null;
  const byRecord = Map.groupBy(requests, (request) => request.employeeRecordId);
  return new Map(
    records.map((record) => [
      record.id,
      recordVacationCounting(contextFor(record), byRecord.get(record.id) ?? []),
    ]),
  );
}

function recordVacationCounting(
  context: VacationCountingContext,
  requests: VacationRequest[],
): RecordVacationCounting {
  const daysByRequestId = new Map<string, Record<string, number>>();
  const daysByYearOf = (request: VacationRequest): Record<string, number> => {
    let days = daysByRequestId.get(request.id);
    if (!days) {
      days = countVacationDaysByYear(request, context);
      daysByRequestId.set(request.id, days);
    }
    return days;
  };
  const balanceByYear = new Map<number, VacationBalance>();
  const balanceFor = (year: number): VacationBalance => {
    let balance = balanceByYear.get(year);
    if (!balance) {
      balance = computeVacationBalance(year, requests, context, daysByYearOf);
      balanceByYear.set(year, balance);
    }
    return balance;
  };
  const totalDaysOf = (request: VacationRequest): number =>
    Object.values(daysByYearOf(request)).reduce((total, days) => total + days, 0);
  return { context, totalDaysOf, balanceFor };
}

/**
 * The jobs each user is assigned to that are planned inside the span, for the
 * approver's conflict hint. Only assignments to jobs planned in the span are
 * read, never a user's assignment history. Null when a read fails.
 */
export async function loadPlannedAssignedJobs(
  organizationId: string,
  userIds: readonly string[],
  span: { from: string; to: string },
): Promise<{
  jobIdsByUserId: Map<string, string[]>;
  plannedJobById: Map<string, { title: string; plannedDate: string }>;
} | null> {
  const admin = createSupabaseAdminClient();
  const { data: assignmentRows, error: assignmentError } = await readInBatches(userIds, (batch) =>
    readCompleteRows(
      (from, to) =>
        admin
          .from('job_assignments')
          .select('job_id, user_id, jobs!inner(planned_date)')
          .eq('organization_id', organizationId)
          .in('user_id', [...batch])
          .gte('jobs.planned_date', span.from)
          .lte('jobs.planned_date', span.to)
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (assignmentError) {
    logError('Error fetching job assignments for vacation approvals:', assignmentError);
    return null;
  }
  const jobIdsByUserId = new Map<string, string[]>();
  for (const assignment of assignmentRows) {
    jobIdsByUserId.set(assignment.user_id, [
      ...(jobIdsByUserId.get(assignment.user_id) ?? []),
      assignment.job_id,
    ]);
  }
  const assignedJobIds = [...new Set(assignmentRows.map((assignment) => assignment.job_id))];
  const { data: jobRows, error: jobError } = await readInBatches(assignedJobIds, (batch) =>
    readCompleteRows(
      (from, to) =>
        admin
          .from('jobs')
          .select('id, title, planned_date')
          .eq('organization_id', organizationId)
          .in('id', [...batch])
          .gte('planned_date', span.from)
          .lte('planned_date', span.to)
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (jobError) {
    logError('Error fetching assigned jobs for vacation approvals:', jobError);
    return null;
  }
  const plannedJobById = new Map<string, { title: string; plannedDate: string }>();
  for (const job of jobRows) {
    if (job.planned_date !== null)
      plannedJobById.set(job.id, { title: job.title, plannedDate: job.planned_date });
  }
  return { jobIdsByUserId, plannedJobById };
}

/**
 * Approved vacation spans per employee record intersecting a date window —
 * the input `resolveDailyTarget` consumes. Only approved requests qualify;
 * pending requests are provisional and never reach targets. A failed read
 * returns null: "no absence" would silently raise every target.
 */
export async function loadApprovedVacationSpansByRecord(
  organizationId: string,
  windowStartIso: string,
  windowEndIso: string,
  /** Narrows the read to these records. */
  employeeRecordIds?: readonly string[],
): Promise<Map<string, ApprovedAbsenceSpan[]> | null> {
  const admin = createSupabaseAdminClient();
  const rows = () =>
    admin
      .from('vacation_requests')
      .select('employee_record_id, start_date, end_date, day_portion')
      .eq('organization_id', organizationId)
      .eq('status', 'approved')
      .lte('start_date', windowEndIso)
      .gte('end_date', windowStartIso);
  const { data, error } = await (employeeRecordIds
    ? readInBatches(employeeRecordIds, (ids) =>
        readCompleteRows(
          (from, to) =>
            rows()
              .in('employee_record_id', [...ids])
              .order('id')
              .range(from, to),
          LIST_ROW_CAP,
        ),
      )
    : readCompleteRows((from, to) => rows().order('id').range(from, to), LIST_ROW_CAP));

  if (error) {
    logError('Failed to load approved vacation spans:', error);
    return null;
  }

  const spansByRecord = new Map<string, ApprovedAbsenceSpan[]>();
  for (const row of data) {
    const spans = spansByRecord.get(row.employee_record_id) ?? [];
    spans.push({
      type: 'vacation',
      startDate: row.start_date,
      endDate: row.end_date,
      dayPortion: toVacationDayPortion(row.day_portion),
    });
    spansByRecord.set(row.employee_record_id, spans);
  }
  return spansByRecord;
}

/**
 * Whether the user has an approved full-day vacation covering the date in
 * this organization (clock-in contradiction rule; resolved at action time).
 */
export async function hasApprovedFullDayVacationOn(
  organizationId: string,
  userId: string,
  dateIso: string,
): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { data: record, error: recordError } = await admin
    .from('employee_records')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('user_id', userId)
    .maybeSingle();
  if (recordError) {
    logError('Failed to load record for vacation clock check:', recordError);
    return false;
  }
  if (!record) return false;

  const { data, error } = await admin
    .from('vacation_requests')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('employee_record_id', record.id)
    .eq('status', 'approved')
    .eq('day_portion', 'full')
    .lte('start_date', dateIso)
    .gte('end_date', dateIso)
    .limit(1);
  if (error) {
    // Fail open: a transient read failure must not lock everyone out of time
    // capture; the approval/correction flow catches contradictions later.
    logError('Failed vacation clock check:', error);
    return false;
  }
  return (data ?? []).length > 0;
}

/**
 * Display names per employee record for the vacation calendar, profile names
 * first; null when a read fails. The caller has resolved the organization.
 */
export async function loadCalendarPersonNames(
  admin: AdminClient,
  orgId: string,
  recordIds: string[],
): Promise<Map<string, string> | null> {
  const { data: records, error: recordsError } = await readInBatches(recordIds, (ids) =>
    admin
      .from('employee_records')
      .select('id, user_id, first_name, last_name')
      .eq('organization_id', orgId)
      .in('id', [...ids]),
  );
  if (recordsError) {
    logError('Failed to load calendar records:', recordsError);
    return null;
  }
  const userIds = [
    ...new Set((records ?? []).map((row) => row.user_id).filter((id): id is string => Boolean(id))),
  ];
  const profilesResult =
    userIds.length > 0
      ? await readInBatches(userIds, (ids) =>
          admin
            .from('profiles')
            .select('id, first_name, last_name')
            .in('id', [...ids]),
        )
      : { data: [], error: null };
  if (profilesResult.error) {
    logError('Failed to load calendar profiles:', profilesResult.error);
    return null;
  }
  const profileByUserId = new Map((profilesResult.data ?? []).map((row) => [row.id, row]));
  return new Map(
    (records ?? []).map((record) => {
      const profile = record.user_id ? profileByUserId.get(record.user_id) : undefined;
      const firstName = profile?.first_name ?? record.first_name ?? '';
      const lastName = profile?.last_name ?? record.last_name ?? '';
      return [record.id, `${firstName} ${lastName}`.trim() || 'Unbekannt'];
    }),
  );
}
