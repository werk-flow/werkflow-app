'use server';
import type { ActionFailure } from '@/lib/action-result';
import { logReadFailure, logReadErrors } from '@/lib/data/read-request-cache';
import { readJobAssignmentOfUser } from '@/lib/jobs/job-access-reads';
import { logError } from '@/lib/logging';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { readCompleteRows, readInBatches, LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { getAuthenticatedUser } from '@/lib/data/cached';
import {
  getTimeEntriesInputSchema,
  timeEntryAuditInputSchema,
  timeEntryAuditRowSchema,
} from './action-schemas';
import {
  type TimeEntry,
  type GetTimeEntriesParams,
  type GetTimeEntriesResult,
  type AuditedEntryState,
  type GetTimeEntryAuditEventsResult,
  type TimeEntryRow,
  type TimeEntryStatus,
  toTimeEntries,
} from './types';
import { canViewEntries } from './helpers';
import { uuidSchema } from '@/lib/validation/uuid';
import { windowReadEnd } from './work-sessions';
import { readWindowProjections } from './entry-window-projections';
import type { getProvisionalTimeCorrectionProjection } from '@/lib/time-corrections/actions';
import { loadApprovedCorrectionProjection } from '@/lib/time-corrections/approved-projection';
import { correctedEntriesInWindow } from '@/lib/time-corrections/projection';
import type { TimeCorrectionApplicationProjection } from '@/lib/time-corrections/types';
import { verifyCurrentMembership } from './action-access';
import { isManagerRole, type OrgRole } from '@/lib/roles';
import { readJobsTimeEntries, readTimeEntriesForJob } from './job-entry-read';

// The Server Actions that read time entries: a window of the organization,
// one job and the jobs of one project.

type ProvisionalSource = Awaited<
  ReturnType<typeof getProvisionalTimeCorrectionProjection>
>['sources'][number];

/** Each official entry with the pending correction that would change it, when one exists. */
function markPendingCorrections(
  entries: readonly TimeEntry[],
  sources: readonly ProvisionalSource[],
): TimeEntry[] {
  const pendingByLegacyId = new Map(
    sources
      .filter((source) => source.sourceKind === 'legacy_entry')
      .map((source) => [source.sourceId, source]),
  );
  const pendingBySegmentId = new Map(
    sources
      .filter((source) => source.sourceKind === 'canonical_segment')
      .map((source) => [source.sourceId, source]),
  );
  const pendingByApplicationId = new Map(
    sources
      .filter((source) => source.sourceKind === 'correction_application')
      .map((source) => [source.sourceId, source]),
  );
  return entries.map((entry) => {
    const pending =
      pendingByLegacyId.get(entry.id) ??
      (entry.canonicalSegmentId ? pendingBySegmentId.get(entry.canonicalSegmentId) : undefined) ??
      (entry.correctionApplicationId ? pendingByApplicationId.get(entry.correctionApplicationId) : undefined);
    return pending
      ? {
          ...entry,
          pendingCorrectionRequestId: pending.requestId,
          pendingCorrectionKind: pending.kind,
        }
      : entry;
  });
}

/**
 * The window's entries the caller may see: legacy rows and canonical entries,
 * with approved corrections applied, filtered to the window, subject and
 * status, marked with their pending corrections and sorted by time.
 */
function visibleWindowEntries(input: {
  legacyRows: TimeEntryRow[];
  canonicalEntries: TimeEntry[];
  applications: readonly TimeCorrectionApplicationProjection[];
  pendingSources: readonly ProvisionalSource[];
  callerRole: OrgRole;
  callerId: string;
  organizationId: string;
  fromTimestamp: number;
  toTimestamp: number;
  userId: string | undefined;
  status: TimeEntryStatus | undefined;
}): TimeEntry[] {
  const { callerRole, callerId, fromTimestamp, toTimestamp, userId, status } = input;
  const visibleEntries = input.legacyRows.filter((entry) =>
    canViewEntries(callerRole, entry.user_id, callerId),
  );
  const visibleCanonicalEntries = input.canonicalEntries.filter((entry) =>
    canViewEntries(callerRole, entry.userId, callerId),
  );
  const projectedEntries = correctedEntriesInWindow(
    [...toTimeEntries(visibleEntries), ...visibleCanonicalEntries],
    input.applications,
    input.organizationId,
    { fromMs: fromTimestamp, toMs: toTimestamp },
  ).filter(
    (entry) =>
      canViewEntries(callerRole, entry.userId, callerId) &&
      (!userId || entry.userId === userId) &&
      (!status || entry.status === status),
  );
  const officialEntries = markPendingCorrections(projectedEntries, input.pendingSources);
  return officialEntries.sort(
    (left, right) => new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime(),
  );
}

export async function getTimeEntries(rawParams: GetTimeEntriesParams): Promise<GetTimeEntriesResult> {
  try {
    const parsed = getTimeEntriesInputSchema.safeParse(rawParams);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const user = await getAuthenticatedUser();
    if (!user) {
      return { success: false, error: 'not_authenticated' };
    }

    const { organizationId, from, to, userId, status } = parsed.data;
    const fromTimestamp = Date.parse(from);
    const toTimestamp = Date.parse(to);
    if (!Number.isFinite(fromTimestamp) || !Number.isFinite(toTimestamp) || fromTimestamp > toTimestamp) {
      return { success: false, error: 'invalid_input' };
    }
    const normalizedFrom = new Date(fromTimestamp).toISOString();
    const normalizedTo = new Date(toTimestamp).toISOString();
    // The read reaches the events that close the window's last day at the next midnight.
    const readTo = new Date(windowReadEnd(toTimestamp)).toISOString();

    const callerRole = await verifyCurrentMembership(organizationId);
    if (!callerRole) {
      return { success: false, error: 'not_a_member' };
    }

    const admin = createSupabaseAdminClient();

    if (userId && !canViewEntries(callerRole, userId, user.id)) {
      return { success: false, error: 'not_authorized' };
    }

    let query = admin
      .from('time_entries')
      .select('*')
      .eq('organization_id', organizationId)
      .gte('timestamp', normalizedFrom)
      .lte('timestamp', readTo)
      .order('timestamp', { ascending: true })
      .order('created_at', { ascending: true })
      .order('id');

    const effectiveUserId = callerRole === 'employee' ? user.id : userId;
    if (effectiveUserId) query = query.eq('user_id', effectiveUserId);

    if (status) {
      query = query.eq('status', status);
    }

    // Every read below depends only on the authorized scope and date window.
    // Start legacy rows alongside projections, not one database roundtrip earlier.
    const [legacyResult, [canonicalResult, applications, provisionalProjection]] = await Promise.all([
      readCompleteRows((from, to) => query.range(from, to), LIST_ROW_CAP),
      readWindowProjections(admin, {
        organizationId,
        from: normalizedFrom,
        to: normalizedTo,
        readTo,
        status,
        effectiveUserId,
      }),
    ]);
    if (legacyResult.error) {
      logError('Error fetching time entries:', legacyResult.error);
      return { success: false, error: 'fetch_failed' };
    }
    if (!canonicalResult.success) {
      return { success: false, error: 'fetch_failed' };
    }
    return {
      success: true,
      entries: visibleWindowEntries({
        legacyRows: legacyResult.data ?? [],
        canonicalEntries: canonicalResult.entries,
        applications,
        pendingSources: provisionalProjection.sources,
        callerRole,
        callerId: user.id,
        organizationId,
        fromTimestamp,
        toTimestamp,
        userId,
        status,
      }),
      provisionalEntries: provisionalProjection.entries,
    };
  } catch (error) {
    logReadFailure('Unexpected error in getTimeEntries:', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** The names of the people with entries on a job, for a manager; null when the names could not be read. */
/**
 * Get all time entries linked to a specific job.
 */
export async function getTimeEntriesForJob(rawJobId: string): Promise<GetTimeEntriesResult> {
  try {
    const parsed = uuidSchema.safeParse(rawJobId);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const jobId = parsed.data;
    const user = await getAuthenticatedUser();
    if (!user) {
      return { success: false, error: 'not_authenticated' };
    }

    const admin = createSupabaseAdminClient();
    // tenant-scope: by-id-then-verified — the caller's membership in the job's organization is verified next, and every later read filters by it.
    const { data: job, error: jobError } = await admin
      .from('jobs')
      .select('id, organization_id')
      .eq('id', jobId)
      .single();

    if (jobError || !job) {
      logReadErrors('getTimeEntriesForJob: read failed', jobError);
      return { success: false, error: 'fetch_failed' };
    }

    const callerRole = await verifyCurrentMembership(job.organization_id);
    if (!callerRole) {
      return { success: false, error: 'not_a_member' };
    }

    if (callerRole !== 'admin' && callerRole !== 'buero') {
      const { data: assignment, error: assignmentError } = await readJobAssignmentOfUser(
        job.organization_id,
        jobId,
        user.id,
      );
      if (assignmentError) return { success: false, error: 'fetch_failed' };

      if (!assignment) {
        return { success: false, error: 'not_authorized' };
      }
    }

    return readTimeEntriesForJob(
      {
        userId: user.id,
        orgId: job.organization_id,
        role: callerRole,
        isManagerOrAbove: isManagerRole(callerRole),
      },
      jobId,
    );
  } catch (error) {
    logError('Unexpected error in getTimeEntriesForJob:', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * The corrected time entries of each authorized job of one project, with the
 * approved corrections and the days read once for all of them; null when a
 * read fails.
 */
async function readProjectJobTimeEntries(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  scope: { organizationId: string; jobIds: readonly string[]; userId: string; isManager: boolean },
): Promise<Array<{ jobId: string; entries: TimeEntry[] }> | null> {
  if (scope.jobIds.length === 0) return [];
  const projectionTime = new Date().toISOString();
  const correctionApplications = await loadApprovedCorrectionProjection(admin, {
    organizationId: scope.organizationId,
    from: '1970-01-01T00:00:00.000Z',
    to: projectionTime,
    ...(!scope.isManager ? { userIds: [scope.userId] } : {}),
  });
  return readJobsTimeEntries(
    admin,
    {
      organizationId: scope.organizationId,
      userId: scope.userId,
      isManager: scope.isManager,
      projectionTime,
      correctionApplications,
    },
    scope.jobIds,
  );
}

export async function getTimeEntriesForProjectJobs(
  rawProjectId: string,
): Promise<{ success: true; jobs: Array<{ jobId: string; entries: TimeEntry[] }> } | ActionFailure> {
  try {
    const parsed = uuidSchema.safeParse(rawProjectId);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const user = await getAuthenticatedUser();
    if (!user) return { success: false, error: 'not_authenticated' };

    const admin = createSupabaseAdminClient();
    // tenant-scope: by-id-then-verified — the caller's membership in the project's organization is verified next, and every later read filters by it.
    const { data: project, error: projectError } = await admin
      .from('projects')
      .select('id, organization_id')
      .eq('id', parsed.data)
      .maybeSingle();
    if (projectError || !project) {
      logReadErrors('getTimeEntriesForProjectJobs: read failed', projectError);
      return { success: false, error: 'fetch_failed' };
    }

    const callerRole = await verifyCurrentMembership(project.organization_id);
    if (!callerRole) return { success: false, error: 'not_a_member' };

    const { data: projectJobs, error: jobsError } = await admin
      .from('jobs')
      .select('id')
      .eq('organization_id', project.organization_id)
      .eq('project_id', project.id);
    if (jobsError) {
      logReadErrors('getTimeEntriesForProjectJobs: read failed', jobsError);
      return { success: false, error: 'fetch_failed' };
    }

    let visibleJobIds = (projectJobs ?? []).map((job) => job.id);
    if (callerRole === 'employee' && visibleJobIds.length > 0) {
      const { data: assignments, error: assignmentsError } = await readInBatches(visibleJobIds, (batch) =>
        admin
          .from('job_assignments')
          .select('job_id')
          .eq('organization_id', project.organization_id)
          .eq('user_id', user.id)
          .in('job_id', [...batch]),
      );
      if (assignmentsError) {
        logReadErrors('getTimeEntriesForProjectJobs: read failed', assignmentsError);
        return { success: false, error: 'fetch_failed' };
      }
      visibleJobIds = assignments.map((assignment) => assignment.job_id);
    }

    const jobs = await readProjectJobTimeEntries(admin, {
      organizationId: project.organization_id,
      jobIds: visibleJobIds,
      userId: user.id,
      isManager: callerRole === 'admin' || callerRole === 'buero',
    });
    if (!jobs) return { success: false, error: 'fetch_failed' };
    return { success: true, jobs };
  } catch (error) {
    logError('Unexpected error in getTimeEntriesForProjectJobs:', error);
    return { success: false, error: 'unexpected_error' };
  }
}

function toAuditedEntryState(state: {
  entry_type: AuditedEntryState['entryType'];
  timestamp: string;
  job_id: string | null;
  status: AuditedEntryState['status'];
}): AuditedEntryState {
  return {
    entryType: state.entry_type,
    timestamp: state.timestamp,
    jobId: state.job_id,
    status: state.status,
  };
}

/**
 * The audit events of Admins' own direct edits and deletions whose entry was
 * recorded inside the window, newest first; optionally of one Admin. Admin
 * and Büro read them, as they read every entry of the organization.
 */
export async function getTimeEntryAuditEvents(rawParams: {
  organizationId: string;
  from: string;
  to: string;
  userId?: string;
}): Promise<GetTimeEntryAuditEventsResult> {
  try {
    const parsed = timeEntryAuditInputSchema.safeParse(rawParams);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const user = await getAuthenticatedUser();
    if (!user) return { success: false, error: 'not_authenticated' };
    const { organizationId, from, to, userId } = parsed.data;
    const fromTimestamp = Date.parse(from);
    const toTimestamp = Date.parse(to);
    if (!Number.isFinite(fromTimestamp) || !Number.isFinite(toTimestamp) || fromTimestamp > toTimestamp) {
      return { success: false, error: 'invalid_input' };
    }

    const callerRole = await verifyCurrentMembership(organizationId);
    if (!callerRole) return { success: false, error: 'not_a_member' };
    if (!isManagerRole(callerRole)) return { success: false, error: 'not_authorized' };

    const admin = createSupabaseAdminClient();
    let query = admin
      .from('time_entry_audit_events')
      .select('id, entry_id, actor_id, action, created_at, before_entry, after_entry')
      .eq('organization_id', organizationId)
      .gte('entry_timestamp', new Date(fromTimestamp).toISOString())
      .lte('entry_timestamp', new Date(toTimestamp).toISOString())
      .order('created_at', { ascending: false })
      .order('id');
    if (userId) query = query.eq('actor_id', userId);
    const { data, error } = await readCompleteRows(
      (rangeFrom, rangeTo) => query.range(rangeFrom, rangeTo),
      LIST_ROW_CAP,
    );
    if (error) {
      logReadFailure('getTimeEntryAuditEvents: audit events read failed', error);
      return { success: false, error: 'fetch_failed' };
    }
    const rows = timeEntryAuditRowSchema.array().safeParse(data);
    if (!rows.success) {
      logReadFailure('getTimeEntryAuditEvents: malformed audit event', { code: 'malformed_row' });
      return { success: false, error: 'fetch_failed' };
    }
    return {
      success: true,
      events: rows.data.map((row) => ({
        id: row.id,
        entryId: row.entry_id,
        actorId: row.actor_id,
        action: row.action,
        createdAt: row.created_at,
        before: toAuditedEntryState(row.before_entry),
        after: row.after_entry ? toAuditedEntryState(row.after_entry) : null,
      })),
    };
  } catch (error) {
    logError('Unexpected error in getTimeEntryAuditEvents:', error);
    return { success: false, error: 'unexpected_error' };
  }
}
