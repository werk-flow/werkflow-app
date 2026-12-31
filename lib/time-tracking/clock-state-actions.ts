'use server';
import type { ActionFailure } from '@/lib/action-result';
import { logReadFailure, logReadErrors } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import { resolveActionContextFor, type ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { readCompleteRows, readInBatches, LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { getAuthenticatedUser } from '@/lib/data/cached';
import { uuidSchema } from '@/lib/validation/uuid';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { readCurrentClockState } from './current-clock-state';
import { endSessionBeforeSignOut } from './sign-out-session-end';
import { ACTIVE_JOB_KINDS, collectActiveJobIds } from './active-jobs';
import { getOpenSessionOrgsForUserOnDay } from './open-session-orgs';
import { getDayBounds } from './action-access';

// The clock Server Actions: the caller's live clock state, the jobs someone
// works on right now, and the clock-out before sign-out.

// ============================================
// Real-Time Clock In/Out Actions
// ============================================

/**
 * Best-effort: clock out the current user in any org where they are currently working today.
 * Used before sign-out so users don't get "stuck clocked in".
 */
// separate-writes: independent — the open session and every organization's open day end in a write of its own; one refusal must not keep the person clocked in elsewhere, and the answer names the organizations that failed. A session already marked recovery_required, or open longer than UNUSUALLY_LONG_SESSION_MS, ends in one recover_end call. When the normal end answers recovery_required, it has set that mark, and a second call ends the session. The mark must survive a failed end, because it keeps the session out of the normal flow until the person or the office settles its time.
export async function clockOutBeforeSignOut(): Promise<
  { success: true; clockedOutOrgIds: string[] } | (ActionFailure & { failedOrgIds?: string[] })
> {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return { success: true, clockedOutOrgIds: [] };
    }

    const admin = createSupabaseAdminClient();
    const openOrgs = await getOpenSessionOrgsForUserOnDay(admin, user.id, new Date(), 'entries-only');
    if (!openOrgs) return { success: false, error: 'fetch_failed' };
    // tenant-scope: cross-organization-by-design — sign-out ends the signed-in user's own open sessions in every organization they belong to.
    // unpaged-read: one-row — time_sessions_open_user_unique allows one open session per person.
    const { data: canonicalSessions, error: canonicalSessionsError } = await admin
      .from('time_sessions')
      .select('id, organization_id, version, status, started_at')
      .eq('user_id', user.id)
      .is('ended_at', null);

    if (canonicalSessionsError || !canonicalSessions) {
      logError('Error fetching canonical sessions before sign-out:', canonicalSessionsError);
      return { success: false, error: 'fetch_failed' };
    }

    if (openOrgs.length === 0 && canonicalSessions.length === 0) {
      return { success: true, clockedOutOrgIds: [] };
    }

    const nowIso = new Date().toISOString();
    const canonicalClosedOrgIds = new Set<string>();
    const legacyClosedOrgIds = new Set<string>();
    const failedOrgIds = new Set<string>();

    for (const session of canonicalSessions) {
      if (await endSessionBeforeSignOut(admin, user.id, session)) {
        canonicalClosedOrgIds.add(session.organization_id);
      } else {
        failedOrgIds.add(session.organization_id);
      }
    }

    for (const org of openOrgs) {
      const { error: insertError } = await admin.from('time_entries').insert({
        user_id: user.id,
        organization_id: org.organizationId,
        entry_type: 'clock_out',
        timestamp: nowIso,
        is_manual: false,
        status: 'approved',
      });

      if (insertError) {
        logError('Error inserting clock_out before sign-out:', insertError);
        failedOrgIds.add(org.organizationId);
        continue;
      }

      legacyClosedOrgIds.add(org.organizationId);
    }

    if (failedOrgIds.size > 0) {
      return {
        success: false,
        error: 'clock_out_incomplete',
        failedOrgIds: [...failedOrgIds],
      };
    }

    return {
      success: true,
      clockedOutOrgIds: [...new Set([...canonicalClosedOrgIds, ...legacyClosedOrgIds])],
    };
  } catch (error) {
    logError('Unexpected error in clockOutBeforeSignOut:', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * Get the caller's current clock state together with active job info.
 * Used by the shared client clock state and Zeiterfassung overview prefetch.
 */
export async function getCurrentClockState(
  rawOrganizationId: string,
): Promise<{ success: true; state: LiveClockState } | ActionFailure> {
  try {
    const parsed = uuidSchema.safeParse(rawOrganizationId);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const organizationId = parsed.data;
    const caller = await resolveActionContextFor(organizationId);
    if (!caller.success) return caller;
    return await readCurrentClockState(caller.context);
  } catch (error) {
    logError('Unexpected error in getCurrentClockState:', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * The active jobs the caller may see, with their projects. An employee learns
 * only which of their own assigned jobs, and the projects of those, someone
 * works on; Admin and Büro see all of them. Null when a read fails.
 */
async function readVisibleActiveWork(
  admin: AdminClient,
  context: ActionContext,
  activeJobIds: string[],
): Promise<{ activeJobIds: string[]; activeProjectIds: string[] } | null> {
  const [jobs, ownAssignments] = await Promise.all([
    readInBatches(activeJobIds, (ids) =>
      admin
        .from('jobs')
        .select('id,project_id')
        .eq('organization_id', context.orgId)
        .in('id', [...ids]),
    ),
    context.isManagerOrAbove
      ? null
      : readInBatches(activeJobIds, (ids) =>
          admin
            .from('job_assignments')
            .select('job_id')
            .eq('organization_id', context.orgId)
            .eq('user_id', context.userId)
            .in('job_id', [...ids]),
        ),
  ]);
  if (jobs.error || ownAssignments?.error) {
    logReadErrors('readVisibleActiveWork: read failed', jobs.error, ownAssignments?.error);
    return null;
  }
  const assignedJobIds = ownAssignments && new Set(ownAssignments.data.map((row) => row.job_id));
  const visible = (jobId: string) => !assignedJobIds || assignedJobIds.has(jobId);
  return {
    activeJobIds: activeJobIds.filter(visible),
    activeProjectIds: [
      ...new Set(jobs.data.flatMap((job) => (job.project_id && visible(job.id) ? [job.project_id] : []))),
    ],
  };
}

/**
 * Get the set of job IDs that currently have at least one worker clocked in.
 * Used for the "active work" pulsation indicator across all tables.
 */
export async function getActiveJobIdsForOrg(
  rawOrganizationId: string,
): Promise<{ success: true; activeJobIds: string[]; activeProjectIds: string[] } | ActionFailure> {
  try {
    const parsed = uuidSchema.safeParse(rawOrganizationId);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const organizationId = parsed.data;
    const caller = await resolveActionContextFor(organizationId);
    if (!caller.success) return caller;

    const admin = createSupabaseAdminClient();
    const { start } = getDayBounds(new Date());

    const [legacyResult, canonicalResult] = await Promise.all([
      readCompleteRows(
        (from, to) =>
          admin
            .from('time_entries')
            .select('user_id, entry_type, timestamp, job_id')
            .eq('organization_id', organizationId)
            .gte('timestamp', start.toISOString())
            .lte('timestamp', new Date().toISOString())
            .neq('status', 'rejected')
            .neq('status', 'pending_delete')
            .order('timestamp', { ascending: false })
            .order('id')
            .range(from, to),
        LIST_ROW_CAP,
      ),
      readCompleteRows(
        (from, to) =>
          admin
            .from('time_segments')
            .select('job_id, time_sessions!inner(status, ended_at)')
            .eq('organization_id', organizationId)
            .is('ended_at', null)
            .is('time_sessions.ended_at', null)
            .in('kind', ACTIVE_JOB_KINDS)
            .not('job_id', 'is', null)
            .order('id')
            .range(from, to),
        LIST_ROW_CAP,
      ),
    ]);

    if (legacyResult.error || canonicalResult.error) {
      logReadFailure('Error fetching active job ids:', legacyResult.error ?? canonicalResult.error);
      return { success: false, error: 'fetch_failed' };
    }

    const activeJobIds = collectActiveJobIds(legacyResult.data, canonicalResult.data);
    const visible = await readVisibleActiveWork(admin, caller.context, activeJobIds);
    return visible ? { success: true, ...visible } : { success: false, error: 'fetch_failed' };
  } catch (error) {
    logError('Unexpected error in getActiveJobIdsForOrg:', error);
    return { success: false, error: 'unexpected_error' };
  }
}
