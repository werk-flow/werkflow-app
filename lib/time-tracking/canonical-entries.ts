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
  userIds?: readonly string[];
  jobId?: string;
  referenceTime?: string;
  /** Reads time that still runs as ended at this instant. */
  endRunningAt?: Date;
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
 * `runningSegments` names the person, activity and start of each segment without an end.
 */
type CanonicalEntries = {
  entries: TimeEntry[];
  recordByUser: ReadonlyMap<string, string>;
  runningSegments: ReadonlyMap<string, RunningActivity>;
};

const NO_CANONICAL_ENTRIES: CanonicalEntries = {
  entries: [],
  recordByUser: new Map(),
  runningSegments: new Map(),
};

/** Internal reader. Callers establish organization and employee authorization first. */
export async function getCanonicalTimeEntries(
  params: CanonicalEntryParams,
): Promise<ActionResult<CanonicalEntries, 'load_failed'>> {
  if (params.userIds?.length === 0) return { success: true, ...NO_CANONICAL_ENTRIES };
  const admin = createSupabaseAdminClient();
  const { data: employees, error: employeeError } = await readCanonicalEmployees(admin, params);
  if (employeeError) {
    logReadFailure('Error fetching employees for canonical time entries:', employeeError);
    return { success: false, error: 'load_failed' };
  }
  if (!employees.length) return { success: true, ...NO_CANONICAL_ENTRIES };
  const userByEmployee = new Map(
    employees.flatMap((employee) =>
      employee.user_id === null ? [] : [[employee.id, employee.user_id] as const],
    ),
  );
  const { data: rows, error } = await readCanonicalSegments(admin, params, [...userByEmployee.keys()]);
  if (error) {
    logReadFailure('Error fetching canonical time segments:', error);
    return { success: false, error: 'load_failed' };
  }
  if (rows.length > LIST_ROW_CAP) {
    logError('Canonical time segment window exceeds the row cap', 'row_cap_exceeded');
    return { success: false, error: 'load_failed' };
  }

  const canonicalRows = rows
    .sort((left, right) => left.started_at.localeCompare(right.started_at) || left.id.localeCompare(right.id))
    .map((row) =>
      toCanonicalSegment(
        params.endRunningAt
          ? {
              ...row,
              ended_at: row.ended_at ?? readOnceStarted(row.started_at, params.endRunningAt).toISOString(),
            }
          : row,
      ),
    );
  const runningSegments = new Map(
    rows.flatMap((row) => {
      const userId = row.ended_at === null ? userByEmployee.get(row.employee_record_id) : undefined;
      return userId === undefined
        ? []
        : [[row.id, { userId, kind: row.kind, startedAt: row.started_at }] as const];
    }),
  );
  const entries = params.jobId
    ? jobSliceEntries(canonicalRows, userByEmployee, params)
    : projectedTransitionEntries(canonicalRows, userByEmployee, {
        from: new Date(params.from),
        to: new Date(params.to),
        now: params.referenceTime ? new Date(params.referenceTime) : new Date(),
      });
  const recordByUser = new Map([...userByEmployee].map(([record, user]) => [user, record] as const));
  return { success: true, entries, recordByUser, runningSegments };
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
  return params.userIds
    ? readInBatches(params.userIds, (batch) =>
        readCompleteRows(
          (from, to) =>
            employeeQuery()
              .in('user_id', [...batch])
              .order('id')
              .range(from, to),
          LIST_ROW_CAP,
        ),
      )
    : readCompleteRows((from, to) => employeeQuery().order('id').range(from, to), LIST_ROW_CAP);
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
      ...(segment.endedAt ? {} : { isRunning: true }),
      sourceKind: 'canonical_segment',
      sourceVersion: row.updated_at,
    });
  }
  return entries;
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
