import 'server-only';

// P1-23 period sources: the bounded reads of every period source, their index
// per employee, and the shapes the period preparation passes between its
// steps. The source reads, their grouping, and the row order are the
// payroll-relevant contract; change them only together with prepareTimePeriod.

import { createHash } from 'node:crypto';

import { getCachedOrganizationCalendar } from '@/lib/data/cached';
import { addLocalDays, resolveBerlinWallTime } from '@werkflow/domain/berlin';
import { employmentOf, isEmployedBetween } from '@/lib/personnel/employment';
import { loadSchoolDaySpansByRecord } from '@/lib/personnel/school-day-server';
import { loadActiveSicknessSpansByRecord } from '@/lib/sickness/server';
import type { AdminClient } from '@/lib/supabase/admin';
import { readCompleteRows } from '@/lib/supabase/query-batches';
import { readCorrectedSessions } from '@/lib/time-corrections/corrected-sessions';
import { correctionDayOwner } from '@/lib/time-corrections/timeline-validation';
import {
  boundaryOf,
  correctionFactToEntry,
  isTimeCorrectionSnapshot,
  type TimeCorrectionApplicationProjection,
  type TimeCorrectionSource,
} from '@/lib/time-corrections/types';
import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import { toTimeSegmentFact } from '@/lib/time-tracking/segments';
import { toStandbyRuleVersions } from '@/lib/time-tracking/standby-rule';
import { TIME_ENTRY_TYPES, type TimeEntry, type TimeEntryRow } from '@/lib/time-tracking/types';
import { constrainedValue } from '@/lib/validation/constrained-value';
import { loadApprovedVacationSpansByRecord } from '@/lib/vacation/server';
import type { TimeAccountPolicy } from './types';

export type PeriodBounds = { start: string; end: string; endExclusive: string };

export type TimePeriodPreparationPayload = {
  employeePayload: Array<Record<string, unknown>>;
  dailyPayload: Array<Record<string, unknown>>;
  sourcePayload: Array<Record<string, unknown>>;
  findingPayload: Array<Record<string, unknown>>;
};

// PostgREST truncates at 1,000 rows without an error, and a period computed or
// exported from a partial read is silently wrong payroll. One month of segments
// for a few hundred employees exceeds LIST_ROW_CAP, so period sources declare
// their own bound and a failed or overflowing read stops the action.
export const PERIOD_SOURCE_ROW_CAP = 200_000;

type PeriodReadError = { code?: string; message: string };

/** Carries the read's code for the log, never its message, which can quote row values. */
const periodSourceFailure = ({ code }: PeriodReadError): Error =>
  Object.assign(new Error('period_source_incomplete'), { code });

export function requirePeriodRows<Row>(result: { data: Row[]; error: PeriodReadError | null }): {
  data: Row[];
} {
  if (result.error) throw periodSourceFailure(result.error);
  return result;
}

export function hashPayload(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function getDateRange(start: string, end: string): string[] {
  const dates: string[] = [];
  for (let date = start; date <= end; date = addLocalDays(date, 1)) dates.push(date);
  return dates;
}

export function getBerlinInstant(localDateTime: string): string {
  const resolved = resolveBerlinWallTime(localDateTime);
  if (!resolved) throw new Error('invalid_berlin_time');
  return resolved.instant.toISOString();
}

/** Where recorded time is read from: one day before the period, so time over its first midnight pairs. */
function dayBeforePeriod(bounds: PeriodBounds): string {
  return getBerlinInstant(`${addLocalDays(bounds.start, -1)}T00:00`);
}

function toLegacyEntries(rows: readonly TimeEntryRow[]): TimeEntry[] {
  return rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    organizationId: row.organization_id,
    entryType: constrainedValue(TIME_ENTRY_TYPES, row.entry_type, 'time_entries.entry_type'),
    timestamp: row.timestamp,
    isManual: row.is_manual,
    status: row.status,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    jobId: row.job_id,
  }));
}

// Time and account sources; started in the same order as before the split so
// the combined Promise.all below keeps one read group.
function startPeriodActivityReads(
  admin: AdminClient,
  context: { orgId: string },
  bounds: PeriodBounds,
  endInstant: string,
) {
  return [
    readCompleteRows(
      (from, to) =>
        admin
          .from('employee_records')
          .select('*, employee_earlier_employments(first_day, last_day)')
          .eq('organization_id', context.orgId)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_accounts')
          .select('*')
          .eq('organization_id', context.orgId)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_account_events')
          .select('*')
          .eq('organization_id', context.orgId)
          .lte('effective_date', bounds.end)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_segments')
          .select('*')
          .eq('organization_id', context.orgId)
          .lt('started_at', endInstant)
          .not('ended_at', 'is', null)
          // From the day before, as the older entries: a corrected session of that day must close.
          .gt('ended_at', dayBeforePeriod(bounds))
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_sessions')
          .select('id, employee_record_id, status, started_at')
          .eq('organization_id', context.orgId)
          .in('status', ['open', 'recovery_required'])
          .lt('started_at', endInstant)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_entries')
          .select('*')
          .eq('organization_id', context.orgId)
          .gte('timestamp', dayBeforePeriod(bounds))
          // An end at the last midnight closes the last day; `readCorrectedSessions` drops a start there.
          .lte('timestamp', endInstant)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
  ] as const;
}

// Schedules, conditions and the job and project numbers; the reads that follow
// the activity reads in the combined Promise.all.
function startPeriodPlanReads(admin: AdminClient, context: { orgId: string }, bounds: PeriodBounds) {
  return [
    readCompleteRows(
      (from, to) =>
        admin
          .from('work_schedules')
          .select('*')
          .eq('organization_id', context.orgId)
          .lte('valid_from', bounds.end)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('employment_conditions')
          .select('*')
          .eq('organization_id', context.orgId)
          .lte('valid_from', bounds.end)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('jobs')
          .select('id, job_number, project_id')
          .eq('organization_id', context.orgId)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('projects')
          .select('id, project_number')
          .eq('organization_id', context.orgId)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
  ] as const;
}

// Correction applications and requests; the last reads of the database group.
function startPeriodCorrectionReads(admin: AdminClient, context: { orgId: string }) {
  return [
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_correction_applications')
          .select('*')
          .eq('organization_id', context.orgId)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_correction_request_sources')
          .select('*')
          .eq('organization_id', context.orgId)
          .order('request_id')
          .order('revision')
          .order('ordinal')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_correction_requests')
          .select('id, subject_employee_record_id, current_revision, status')
          .eq('organization_id', context.orgId)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_correction_request_revisions')
          .select('request_id, revision, before_snapshot, proposed_snapshot')
          .eq('organization_id', context.orgId)
          .order('request_id')
          .order('revision')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
  ] as const;
}

/**
 * The people with a result in the period's last close; empty for a period that never closed. The
 * close version stays while the period is open, so the fingerprint need not know it.
 */
async function readLastCloseRecordIds(
  admin: AdminClient,
  organizationId: string,
  bounds: PeriodBounds,
): Promise<ReadonlySet<string>> {
  const period = await admin
    .from('time_periods')
    .select('current_close_version_id')
    .eq('organization_id', organizationId)
    .eq('period_start_date', bounds.start)
    .eq('period_end_date', bounds.end)
    .maybeSingle();
  if (period.error) throw periodSourceFailure(period.error);
  const closeId = period.data?.current_close_version_id;
  if (!closeId) return new Set();
  const close = await admin
    .from('time_period_close_versions')
    .select('calculation_id')
    .eq('organization_id', organizationId)
    .eq('id', closeId)
    .single();
  if (close.error) throw periodSourceFailure(close.error);
  const { data } = await readCompleteRows(
    (from, to) =>
      admin
        .from('time_period_employee_results')
        .select('employee_record_id')
        .eq('organization_id', organizationId)
        .eq('calculation_id', close.data.calculation_id)
        .order('id')
        .range(from, to),
    PERIOD_SOURCE_ROW_CAP,
  ).then(requirePeriodRows);
  return new Set(data.map((result) => result.employee_record_id));
}

async function loadPeriodSources(
  admin: AdminClient,
  context: { orgId: string },
  bounds: PeriodBounds,
  endInstant: string,
) {
  const [
    { data: employees },
    { data: accounts },
    { data: accountEvents },
    { data: segments },
    { data: sessions },
    { data: legacyRows },
    { data: schedules },
    { data: conditions },
    { data: jobs },
    { data: projects },
    { data: correctionApplications },
    { data: correctionSources },
    { data: correctionRequests },
    { data: correctionRevisions },
    calendar,
    vacations,
    sickness,
    school,
    lastCloseRecordIds,
    standbyRuleRows,
  ] = await Promise.all([
    ...startPeriodActivityReads(admin, context, bounds, endInstant),
    ...startPeriodPlanReads(admin, context, bounds),
    ...startPeriodCorrectionReads(admin, context),
    getCachedOrganizationCalendar(context.orgId),
    loadApprovedVacationSpansByRecord(context.orgId, bounds.start, bounds.end),
    loadActiveSicknessSpansByRecord(context.orgId, bounds.start, bounds.end),
    loadSchoolDaySpansByRecord(context.orgId, bounds.start, bounds.end),
    readLastCloseRecordIds(admin, context.orgId, bounds),
    // Read fresh, not cached: the close compares the same rows in its fingerprint.
    admin
      .from('standby_working_time_rules')
      .select('effective_from, counts_as_working_time, recorded_at, carried_over')
      .eq('organization_id', context.orgId)
      .lte('effective_from', bounds.end)
      .order('effective_from')
      .order('recorded_at')
      .order('id')
      .then(({ data, error }) => requirePeriodRows({ data: data ?? [], error })),
  ]);
  // A failed absence read is not "no absence": it would raise every target.
  if (!vacations || !sickness || !school) throw new Error('period_source_incomplete: absences');
  return {
    employees,
    accounts,
    accountEvents,
    segments,
    sessions,
    legacyRows,
    schedules,
    conditions,
    jobs,
    projects,
    correctionApplications,
    correctionSources,
    correctionRequests,
    correctionRevisions,
    calendar,
    vacations,
    sickness,
    school,
    lastCloseRecordIds,
    standbyRules: toStandbyRuleVersions(standbyRuleRows.data),
  };
}

export type PeriodSources = Awaited<ReturnType<typeof loadPeriodSources>>;
export type PeriodEmployee = PeriodSources['employees'][number];

function groupAccountEventsByEmployee(
  accountEvents: PeriodSources['accountEvents'],
): Map<string, PeriodSources['accountEvents']> {
  const eventsByEmployee = new Map<string, typeof accountEvents>();
  for (const event of accountEvents ?? []) {
    const list = eventsByEmployee.get(event.employee_record_id) ?? [];
    list.push(event);
    eventsByEmployee.set(event.employee_record_id, list);
  }
  return eventsByEmployee;
}

function projectApprovedCorrectionApplications(
  sources: PeriodSources,
): TimeCorrectionApplicationProjection[] {
  const { correctionSources, correctionApplications } = sources;
  const correctionSourcesByRevision = new Map<string, TimeCorrectionSource[]>();
  for (const source of correctionSources ?? []) {
    const sourceId =
      source.time_entry_id ??
      source.time_session_id ??
      source.time_segment_id ??
      source.correction_application_id;
    if (!sourceId) continue;
    const key = `${source.request_id}:${source.revision}`;
    const list = correctionSourcesByRevision.get(key) ?? [];
    list.push({
      kind: source.source_kind,
      id: sourceId,
      version: source.source_version,
    });
    correctionSourcesByRevision.set(key, list);
  }
  return (correctionApplications ?? []).flatMap((application) => {
    if (!isTimeCorrectionSnapshot(application.applied_snapshot)) return [];
    return [
      {
        applicationId: application.id,
        requestId: application.request_id,
        appliedAt: application.applied_at,
        appliedBy: application.applied_by,
        sourceFingerprint: application.source_fingerprint,
        snapshot: application.applied_snapshot,
        sources: correctionSourcesByRevision.get(`${application.request_id}:${application.revision}`) ?? [],
      },
    ];
  });
}

/**
 * The entries of the period that wait for approval. The period close guard repeats this rule in SQL
 * (20271222120065_keep_a_month_open_for_time_waiting_for_approval.sql).
 */
function pendingEntriesOf(rows: readonly TimeEntryRow[], { start, end }: PeriodBounds): TimeEntry[] {
  return toLegacyEntries(rows.filter(({ status }) => status === 'pending')).filter((entry) => {
    const date = entryBusinessDate(entry);
    return start <= date && date <= end;
  });
}

/**
 * Each employee record's recorded time: the clock entries of its corrected live sessions, older
 * entries and corrections in one order, and the live segments of its uncorrected sessions, which
 * count as they are. A correction counts on the record it names, also after that record lost its
 * login; an older entry names only the person and counts on the record they hold now.
 */
function groupRecordedTimeByEmployee(
  sources: PeriodSources,
  context: { orgId: string },
  bounds: PeriodBounds,
  startInstant: string,
  endInstant: string,
) {
  const { employees, segments, legacyRows } = sources;
  const applications = projectApprovedCorrectionApplications(sources);
  const to = new Date(endInstant);
  const { entries, uncorrected } = readCorrectedSessions({
    segments: segments.map((row) => ({ row, segment: toTimeSegmentFact(row) })),
    olderEntries: toLegacyEntries(legacyRows.filter(({ operation_id }) => operation_id === null)),
    // The clock writes an operation id only on an entry that ends older time.
    handOvers: toLegacyEntries(legacyRows.filter(({ operation_id }) => operation_id !== null)),
    applications,
    organizationId: context.orgId,
    userByEmployee: new Map(employees.map((employee) => [employee.id, employee.user_id ?? employee.id])),
    window: { from: new Date(dayBeforePeriod(bounds)), to, now: to },
  });
  const recordBySegment = new Map(segments.map((row) => [row.id, row.employee_record_id]));
  const recordByFact = new Map(
    applications.flatMap((application) =>
      application.snapshot.facts.map(
        (fact) => [correctionFactToEntry(fact, application).id, fact.employeeRecordId] as const,
      ),
    ),
  );
  const recordByUser = new Map(employees.map((employee) => [employee.user_id, employee.id]));
  const periodStart = Date.parse(startInstant);
  return {
    entriesByEmployee: Map.groupBy(entries, (entry) =>
      entry.canonicalSegmentId
        ? recordBySegment.get(entry.canonicalSegmentId)
        : entry.correctionApplicationId
          ? recordByFact.get(boundaryOf(entry).id)
          : recordByUser.get(entry.userId),
    ),
    segmentsByEmployee: Map.groupBy(
      uncorrected.flatMap(({ row }) => (Date.parse(row.ended_at ?? '') > periodStart ? [row] : [])),
      (row) => row.employee_record_id,
    ),
    pendingByEmployee: Map.groupBy(pendingEntriesOf(legacyRows, bounds), ({ userId }) =>
      recordByUser.get(userId),
    ),
  };
}

/**
 * The person's submitted or clarifying correction whose current revision changes time of the period: a
 * recorded fact it replaces or a proposed one belongs to a day of the period. The period close guard
 * repeats this rule in SQL (20271204110011_keep_a_month_open_for_every_pending_correction.sql).
 */
export function findPendingCorrectionRequest(
  employeeRecordId: string,
  shared: Pick<PeriodShared, 'startInstant' | 'endInstant'> & {
    sources: Pick<PeriodSources, 'correctionRequests' | 'correctionRevisions'>;
  },
): PeriodSources['correctionRequests'][number] | undefined {
  const { startInstant, endInstant } = shared;
  const { correctionRequests, correctionRevisions } = shared.sources;
  const pendingRequests = (correctionRequests ?? []).filter(
    (request) =>
      request.subject_employee_record_id === employeeRecordId &&
      ['submitted', 'clarification_required'].includes(request.status),
  );
  // Merged snapshots mix `+00:00` database text with `Z` ISO text; compare
  // instants, not strings. Start inclusive, end exclusive.
  const periodStart = Date.parse(startInstant);
  const periodEnd = Date.parse(endInstant);
  return pendingRequests.find((request) => {
    const revision = (correctionRevisions ?? []).find(
      (item) => item.request_id === request.id && item.revision === request.current_revision,
    );
    if (!revision) return false;
    return [revision.before_snapshot, revision.proposed_snapshot].some(
      (snapshot) =>
        isTimeCorrectionSnapshot(snapshot) &&
        snapshot.facts.some((fact) => {
          const instant = correctionDayOwner(fact).getTime();
          return instant >= periodStart && instant < periodEnd;
        }),
    );
  });
}

function indexPeriodSources(
  sources: PeriodSources,
  context: { orgId: string },
  bounds: PeriodBounds,
  startInstant: string,
  endInstant: string,
) {
  const { accounts, accountEvents } = sources;
  const { employees, projects, jobs } = sources;
  const accountByEmployee = new Map((accounts ?? []).map((account) => [account.employee_record_id, account]));
  const eventsByEmployee = groupAccountEventsByEmployee(accountEvents);
  const { entriesByEmployee, segmentsByEmployee, pendingByEmployee } = groupRecordedTimeByEmployee(
    sources,
    context,
    bounds,
    startInstant,
    endInstant,
  );
  const isEmployedInPeriod = (employee: (typeof employees)[number]) =>
    isEmployedBetween(employmentOf(employee), bounds.start, bounds.end);
  const periodEmployees = (employees ?? []).filter(isEmployedInPeriod);
  // People outside the period matter only with recorded time or an open correction in it, or a result
  // in its last close.
  const hasEntryInPeriod = (employee: (typeof employees)[number]) =>
    (entriesByEmployee.get(employee.id) ?? []).some(
      ({ timestamp }) => Date.parse(timestamp) >= Date.parse(startInstant),
    );
  const leftOutEmployees = (employees ?? []).filter(
    (employee) =>
      !isEmployedInPeriod(employee) &&
      (segmentsByEmployee.has(employee.id) ||
        hasEntryInPeriod(employee) ||
        pendingByEmployee.has(employee.id) ||
        sources.lastCloseRecordIds.has(employee.id) ||
        findPendingCorrectionRequest(employee.id, { startInstant, endInstant, sources }) !== undefined),
  );
  const projectNumberById = new Map((projects ?? []).map((project) => [project.id, project.project_number]));
  const jobById = new Map((jobs ?? []).map((job) => [job.id, job]));
  const dates = getDateRange(bounds.start, bounds.end);
  const dateBounds = new Map(
    dates.map((date) => [
      date,
      {
        start: new Date(getBerlinInstant(`${date}T00:00`)).getTime(),
        end: new Date(getBerlinInstant(`${addLocalDays(date, 1)}T00:00`)).getTime(),
      },
    ]),
  );
  return {
    accountByEmployee,
    eventsByEmployee,
    entriesByEmployee,
    segmentsByEmployee,
    pendingByEmployee,
    periodEmployees,
    leftOutEmployees,
    projectNumberById,
    jobById,
    dates,
    dateBounds,
  };
}

type PeriodIndex = ReturnType<typeof indexPeriodSources>;
export type PeriodPolicies = Map<string, TimeAccountPolicy | null>;
export type PeriodShared = {
  bounds: PeriodBounds;
  startInstant: string;
  endInstant: string;
  sources: PeriodSources;
  index: PeriodIndex;
  payloads: TimePeriodPreparationPayload;
};

/** Reads every period source, then indexes it per employee and date. */
export async function loadIndexedPeriodSources(input: {
  admin: AdminClient;
  context: { orgId: string };
  bounds: PeriodBounds;
  startInstant: string;
  endInstant: string;
}): Promise<{ sources: PeriodSources; index: PeriodIndex }> {
  const { admin, context, bounds, startInstant, endInstant } = input;
  const sources = await loadPeriodSources(admin, context, bounds, endInstant);
  const index = indexPeriodSources(sources, context, bounds, startInstant, endInstant);
  return { sources, index };
}
