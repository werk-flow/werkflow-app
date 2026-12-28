import 'server-only';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { readCompleteRows, readInBatches, LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import type { ActionResult } from '@/lib/action-result';
import type { Tables } from '@werkflow/database-types';
import {
  projectTimeSegmentsToLegacyTransitions,
  readOnceStarted,
  splitSegmentAtLocalDayBoundaries,
  toTimeActivitySelection,
  toTimeSegmentFact,
  type RunningActivity,
  type TimeSegmentFact,
} from './segments';
import type { TimeEntry } from './types';

type CanonicalEntryParams = {
  organizationId: string;
  from: string;
  to: string;
  userId?: string | undefined;
  jobId?: string;
  referenceTime?: string;
};

/** A canonical segment with the row timestamps its projected entries carry. */
export type CanonicalSegment = {
  row: Pick<Tables<'time_segments'>, 'created_at' | 'updated_at'>;
  segment: TimeSegmentFact;
};

/** The columns `toCanonicalSegment` reads. */
export const CANONICAL_SEGMENT_COLUMNS =
  'id, session_id, organization_id, employee_record_id, kind, allocation_kind, job_id, internal_type, travel_route, travel_role, standby_context, started_at, ended_at, created_at, updated_at';

export function toCanonicalSegment(
  row: CanonicalSegment['row'] & Parameters<typeof toTimeSegmentFact>[0],
): CanonicalSegment {
  return { row, segment: toTimeSegmentFact(row) };
}

/**
 * The entries of the canonical segments, and the employee record each person
 * of the read holds in the organization now: the records whose segments count,
 * and the effective records of the correction facts (`keepEffectiveFacts`).
 */
type CanonicalEntries = {
  entries: TimeEntry[];
  recordByUser: ReadonlyMap<string, string>;
};

const NO_CANONICAL_ENTRIES: CanonicalEntries = {
  entries: [],
  recordByUser: new Map(),
};

/** Internal reader. Callers establish organization and employee authorization first. */
export async function getCanonicalTimeEntries(
  params: CanonicalEntryParams,
): Promise<ActionResult<CanonicalEntries, 'load_failed'>> {
  const read = await readCanonicalTime(params);
  return read.success ? { success: true, entries: read.entries, recordByUser: read.recordByUser } : read;
}

/** The same authorized read, retaining the segments for the Zeitkonto's pairing. */
export async function readCanonicalTime(
  params: CanonicalEntryParams,
): Promise<ActionResult<CanonicalEntries & { segments: CanonicalSegment[] }, 'load_failed'>> {
  const admin = createSupabaseAdminClient();
  const { data: employees, error: employeeError } = await readCanonicalEmployees(admin, params);
  if (employeeError) {
    logReadFailure('Error fetching employees for canonical time entries:', employeeError);
    return { success: false, error: 'load_failed' };
  }
  if (!employees.length) return { success: true, ...NO_CANONICAL_ENTRIES, segments: [] };
  const userByEmployee = new Map(
    employees.flatMap((employee) =>
      employee.user_id === null ? [] : [[employee.id, employee.user_id] as const],
    ),
  );
  const { data: rows, error } = await readCanonicalSegments(admin, params, [...userByEmployee.keys()]);
  if (!hasWholeSegmentWindow(rows, error)) return { success: false, error: 'load_failed' };

  const canonicalRows = inStartOrder(rows).map(toCanonicalSegment);
  const entries = params.jobId
    ? jobSliceEntries(canonicalRows, userByEmployee, params)
    : projectedTransitionEntries(canonicalRows, userByEmployee, {
        from: new Date(params.from),
        to: new Date(params.to),
        now: params.referenceTime ? new Date(params.referenceTime) : new Date(),
      });
  const recordByUser = new Map([...userByEmployee].map(([record, user]) => [user, record] as const));
  return { success: true, entries, recordByUser, segments: canonicalRows };
}

/**
 * The entries these people's segments stand for, with time that still runs as if it ended at
 * `endRunningAt`, and the activity of each segment without an end; null when the read fails. The join
 * finds the people, so the read waits for no read of their employee records. Callers establish
 * organization and employee authorization first.
 */
export async function getCanonicalEntriesOfUsers(
  admin: AdminClient,
  window: {
    organizationId: string;
    userIds: readonly string[];
    from: string;
    to: string;
    endRunningAt: Date;
  },
): Promise<{ entries: TimeEntry[]; runningSegments: ReadonlyMap<string, RunningActivity> } | null> {
  const { data: rows, error } = await readInBatches(window.userIds, (batch) =>
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_segments')
          .select(`${CANONICAL_SEGMENT_COLUMNS}, person:employee_records!inner(user_id)`)
          .eq('organization_id', window.organizationId)
          .in('person.user_id', [...batch])
          .lte('started_at', window.to)
          .or(`ended_at.is.null,ended_at.gte.${window.from}`)
          .order('started_at', { ascending: true })
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (!hasWholeSegmentWindow(rows, error)) return null;

  const userByEmployee = new Map(
    rows.flatMap((row) =>
      row.person.user_id === null ? [] : [[row.employee_record_id, row.person.user_id] as const],
    ),
  );
  const canonicalRows = inStartOrder(rows).map((row) =>
    toCanonicalSegment({
      ...row,
      ended_at: row.ended_at ?? readOnceStarted(row.started_at, window.endRunningAt).toISOString(),
    }),
  );
  return {
    entries: withSegmentActivity(
      projectedTransitionEntries(canonicalRows, userByEmployee, {
        from: new Date(window.from),
        to: new Date(window.to),
        now: new Date(),
      }),
      canonicalRows,
    ),
    runningSegments: new Map(
      rows.flatMap((row) => {
        const userId = row.ended_at === null ? row.person.user_id : null;
        return userId === null
          ? []
          : [[row.id, { userId, kind: row.kind, startedAt: row.started_at }] as const];
      }),
    ),
  };
}

type SegmentRow = Pick<Tables<'time_segments'>, 'id' | 'started_at'>;

/** Whether the read returned every segment of its window; a failed or cut one is logged. */
function hasWholeSegmentWindow(rows: readonly SegmentRow[], error: unknown): boolean {
  if (error) logReadFailure('Error fetching canonical time segments:', error);
  else if (rows.length > LIST_ROW_CAP)
    logError('Canonical time segment window exceeds the row cap', 'row_cap_exceeded');
  else return true;
  return false;
}

/** Batches of people arrive one after the other, so the rows are ordered over all of them. */
function inStartOrder<Row extends SegmentRow>(rows: readonly Row[]): Row[] {
  return rows.toSorted(
    (left, right) => left.started_at.localeCompare(right.started_at) || left.id.localeCompare(right.id),
  );
}

function readCanonicalEmployees(admin: AdminClient, params: CanonicalEntryParams) {
  const employeeQuery = () => {
    const query = admin
      .from('employee_records')
      .select('id, user_id')
      .eq('organization_id', params.organizationId)
      .not('user_id', 'is', null);
    return params.userId ? query.eq('user_id', params.userId) : query;
  };
  return readCompleteRows((from, to) => employeeQuery().order('id').range(from, to), LIST_ROW_CAP);
}

function readCanonicalSegments(
  admin: AdminClient,
  params: CanonicalEntryParams,
  employeeRecordIds: string[],
) {
  return readInBatches(employeeRecordIds, (employeeIds) => {
    let segmentQuery = admin
      .from('time_segments')
      .select(CANONICAL_SEGMENT_COLUMNS)
      .eq('organization_id', params.organizationId)
      .in('employee_record_id', [...employeeIds])
      .lte('started_at', params.to)
      .or(`ended_at.is.null,ended_at.gte.${params.from}`)
      .order('started_at', { ascending: true })
      .order('id');
    if (params.jobId) segmentQuery = segmentQuery.eq('job_id', params.jobId);
    return readCompleteRows((from, to) => segmentQuery.range(from, to), LIST_ROW_CAP);
  });
}

/**
 * The window's transitions projected from the segments, as the time entries
 * the week and the clock read; a segment of an employee without a user has none.
 */
export function projectedTransitionEntries(
  canonicalRows: readonly CanonicalSegment[],
  userByEmployee: ReadonlyMap<string, string>,
  window: { from: Date; to: Date; now: Date },
): TimeEntry[] {
  const entryContextBySegmentId = new Map(
    canonicalRows.map(({ row, segment }) => [segment.id, { row, segment }]),
  );
  const entries: TimeEntry[] = [];
  const points = projectTimeSegmentsToLegacyTransitions(
    canonicalRows.map(({ segment }) => segment),
    window.from,
    window.to,
    window.now,
  );
  for (const [pointIndex, point] of points.entries()) {
    const context = entryContextBySegmentId.get(point.segmentId);
    if (!context) continue;
    const { row, segment } = context;
    const userId = userByEmployee.get(segment.employeeRecordId);
    if (!userId) continue;
    entries.push({
      id: `${segment.id}:${point.sliceIndex}:${pointIndex}:${point.entryType}`,
      userId,
      organizationId: segment.organizationId,
      entryType: point.entryType,
      timestamp: point.timestamp,
      isManual: false,
      jobId: segment.jobId ?? null,
      status: 'approved',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      activityKind: segment.kind,
      ...(segment.kind === 'standby' ? { standbyContext: segment.standbyContext } : {}),
      canonicalSegmentId: segment.id,
      ...(point.endedBreakSegmentId ? { endedBreakSegmentId: point.endedBreakSegmentId } : {}),
      ...(segment.endedAt ? {} : { isRunning: true }),
      sourceKind: 'canonical_segment',
      sourceVersion: row.updated_at,
    });
  }
  return entries;
}

/** The segments' entries with each segment's activity and its details, such as the travel route. */
export function withSegmentActivity(
  entries: readonly TimeEntry[],
  segments: readonly CanonicalSegment[],
): TimeEntry[] {
  const activityBySegment = new Map(
    segments.map(({ segment }) => [segment.id, toTimeActivitySelection(segment)]),
  );
  return entries.map((entry) => ({
    ...entry,
    activitySelection: activityBySegment.get(entry.canonicalSegmentId ?? ''),
  }));
}

/** One start and end pair per day slice of each segment, for a window filtered to one job. */
function jobSliceEntries(
  canonicalRows: CanonicalSegment[],
  userByEmployee: ReadonlyMap<string, string>,
  params: CanonicalEntryParams,
): TimeEntry[] {
  const rangeStart = new Date(params.from);
  const rangeEnd = new Date(params.to);
  const entries: TimeEntry[] = [];
  for (const { row, segment } of canonicalRows) {
    const userId = userByEmployee.get(segment.employeeRecordId);
    if (!userId) continue;
    const slices = splitSegmentAtLocalDayBoundaries(
      segment,
      rangeStart,
      rangeEnd,
      params.referenceTime ? new Date(params.referenceTime) : new Date(),
    );
    for (const [sliceIndex, slice] of slices.entries()) {
      const startType = segment.kind === 'break' ? 'break_start' : 'clock_in';
      const endType = segment.kind === 'break' ? 'break_end' : 'clock_out';
      const common = {
        userId,
        organizationId: segment.organizationId,
        isManual: false,
        jobId: segment.jobId ?? null,
        status: 'approved' as const,
        reviewedBy: null,
        reviewedAt: null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        activityKind: segment.kind,
        ...(segment.kind === 'standby' ? { standbyContext: segment.standbyContext } : {}),
        canonicalSegmentId: segment.id,
        sourceKind: 'canonical_segment' as const,
        sourceVersion: row.updated_at,
      };
      entries.push({
        ...common,
        id: `${segment.id}:${sliceIndex}:start`,
        entryType: startType,
        timestamp: slice.startedAt,
        ...(segment.endedAt === null && slice.endedAt === null ? { isRunning: true } : {}),
      });
      if (slice.endedAt) {
        entries.push({
          ...common,
          id: `${segment.id}:${sliceIndex}:end`,
          entryType: endType,
          timestamp: slice.endedAt,
        });
      }
    }
  }
  return entries;
}
