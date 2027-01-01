'use server';
import { getLocalDayEnd, getLocalDayStart } from '@werkflow/domain/berlin';
import { correctionDayOwner } from '@/lib/time-corrections/timeline-validation';
import { isSameSourceVersion } from '@/lib/time-corrections/types';
import { readProvisionalTimeCorrectionProjection } from '@/lib/time-corrections/provisional-projection-read';
import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import { constrainedValue } from '@/lib/validation/constrained-value';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { getAuthenticatedUser, getCachedMemberships } from '@/lib/data/cached';
import {
  calendarEntryIdListSchema,
  saveEntryBlockInputSchema,
  optionalOrganizationIdSchema,
  reviewChangeRequestInputSchema,
  reviewEntriesInputSchema,
} from './action-schemas';
import {
  submittedEntries,
  type InteractiveCalendarSession,
  type SeenEntry,
  type ReviewEntryResult,
  type GetPendingSessionsResult,
  type ChangeRequest,
  type ReviewChangeRequestResult,
  type GetChangeRequestsResult,
  toChangeRequest,
  TIME_ENTRY_TYPES,
} from './types';
import { canViewChangeRequest } from './change-request-visibility';
import { readPendingChangeRequestData } from './change-request-reader';
import { correctedBreaksAsTheyCount } from '@/lib/time-corrections/projection';
import { canViewEntries } from './helpers';
import { approvalBlocks, limitedApprovalBlock } from './pending-sessions';
import { readOrganizationSettings } from './organization-settings-read';
import type { BlockEdit } from './entry-block-rules';
import {
  readApprovalJobTitles,
  readPendingChangeRequestQueue,
  readPendingSessionQueue,
} from './approval-queue';
import {
  entriesTouchClosedTimePeriod,
  timeEntryBatchFailure,
  timeWriteFailure,
  touchesClosedTimePeriod,
} from './closed-periods';
import { isUuid } from '@/lib/validation/uuid';
import { resolveActionContext } from '@/lib/org/action-context';
import {
  authorizeResponsibilityForTargets,
  findEffectiveResponsibilityHolder,
  loadResponsibilityRuntimeState,
} from '@/lib/responsibilities/server';
import { getCurrentOrgId, verifyCurrentMembership } from './action-access';
import { faultOfNewEntries, readDaysOfEntries } from './recorded-days';
import { readEntriesForReview, readReviewStamp, type ReviewEntry } from './review-entry-reads';
import { canAdminister } from '@/lib/org/can-administer';

// The approval Server Actions: the pending queues, the review of pending
// entries and the decision on a change request.

// ============================================
// Review Actions
// ============================================

const REVIEW_BATCH_LIMIT = 1000;

/** Why the pending entries cannot count beside the time recorded on their days, or null when they can. */
async function refusalOfApproval(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  organizationId: string,
  entries: readonly ReviewEntry[],
): Promise<'fetch_failed' | 'correction_timeline_conflict' | null> {
  const filed = entries.map((entry) => ({
    userId: entry.user_id,
    entryType: constrainedValue(TIME_ENTRY_TYPES, entry.entry_type, 'time_entries.entry_type'),
    timestamp: entry.timestamp,
  }));
  const days = await readDaysOfEntries(admin, organizationId, filed);
  if (!days) return 'fetch_failed';
  return faultOfNewEntries(days, new Set(entries.map(({ id }) => id)))
    ? 'correction_timeline_conflict'
    : null;
}

/**
 * Approve or reject pending entries in one round trip: one session, one
 * calendar day or the whole approval backlog. The caller's organization comes
 * first, and only its entries are read: an entry of another organization is
 * refused like an unknown id. The time_approval responsibility is resolved
 * for every person of the selection from one load at action time, so a stale
 * view never preserves authority, and only an approver of every person learns
 * that an entry was already decided or changed since the caller saw it. The
 * decision covers the times the caller saw: a changed entry refuses it, here
 * and again under the row lock. The database function applies the decision to
 * every entry or to none. Rejected entries stay in history with status
 * 'rejected'.
 */
export async function reviewEntries(
  seen: SeenEntry[],
  decision: 'approved' | 'rejected',
): Promise<ReviewEntryResult> {
  try {
    const parsed = reviewEntriesInputSchema.safeParse({ entries: seen, decision });
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const versions = new Map(parsed.data.entries.map(({ id, version }) => [id, version]));
    const ids = [...versions.keys()];
    if (ids.length === 0 || ids.length > REVIEW_BATCH_LIMIT) {
      return { success: false, error: 'invalid_input' };
    }
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    const { userId, orgId: organizationId } = caller.context;

    const admin = createSupabaseAdminClient();
    const loaded = await readEntriesForReview(admin, organizationId, ids);
    if (!loaded.success) return loaded;
    const { entries } = loaded;

    // Read beside the responsibility and judged last: a failure counts only once its turn comes.
    const dayChecks = Promise.all([
      touchesClosedTimePeriod(
        admin,
        organizationId,
        entries.map((entry) => entry.timestamp),
      ),
      parsed.data.decision === 'approved' ? refusalOfApproval(admin, organizationId, entries) : null,
    ]);
    // eslint-disable-next-line no-restricted-syntax -- a call refused earlier no longer needs this answer; every other call gets the failure from the await below
    dayChecks.catch(() => undefined);
    // Read after the entries, so a role or a responsibility that changed meanwhile already counts.
    const responsibilityState = await loadResponsibilityRuntimeState(organizationId);
    if (!responsibilityState) return { success: false, error: 'responsibility_load_failed' };

    const targetUserIds = [...new Set(entries.map((entry) => entry.user_id))];
    const targets = targetUserIds.map((targetUserId) => ({
      userId: targetUserId,
      role: responsibilityState.roleByUser.get(targetUserId) ?? null,
    }));
    if (targets.some((target) => target.role === null)) {
      return { success: false, error: 'target_not_found' };
    }
    // The state was read for this decision. A stale UI can never preserve
    // authority after a delegation expires.
    const authorization = authorizeResponsibilityForTargets(responsibilityState, {
      responsibility: 'time_approval',
      actorUserId: userId,
      targets,
    });
    if (!authorization.success) return authorization;
    if (entries.some((entry) => entry.status !== 'pending')) {
      return { success: false, error: 'entry_not_pending' };
    }
    if (entries.some(({ id, updated_at }) => !isSameSourceVersion(versions.get(id) ?? '', updated_at))) {
      return { success: false, error: 'stale_version' };
    }
    // An entry of a closed month keeps its review state until a reopen, and only then does it matter
    // whether time clocked or corrected since the entries were filed covers them now.
    const [inClosedPeriod, refusal] = await dayChecks;
    if (inClosedPeriod) return { success: false, error: 'period_closed' };
    if (refusal) return { success: false, error: refusal };

    // One transaction: the function re-checks every entry under lock and reviews all or none.
    const { data: reviewed, error: reviewError } = await admin.rpc(
      'review_seen_time_entries',
      rpcArgs('review_seen_time_entries', {
        p_actor_id: userId,
        p_organization_id: organizationId,
        p_versions: Array.from(versions, ([id, updated_at]) => ({ id, updated_at })),
        p_decision: parsed.data.decision,
        p_authorized_user_ids: targetUserIds,
      }),
    );
    if (reviewError) return timeEntryBatchFailure('Error reviewing entries:', reviewError, 'update_failed');
    // Read after the commit: a stamp another writer wrote since names a commit that the
    // list's read after this answer already sees, so covering its events stays safe.
    const [stampedEntryId = ''] = ids;
    return { success: true, reviewed, stamp: await readReviewStamp(admin, organizationId, stampedEntryId) };
  } catch (error) {
    logError('Unexpected error in reviewEntries:', error);
    return { success: false, error: 'unexpected_error' };
  }
}

// The attention counts (lib/attention/actions.ts) are the one counting pipeline behind
// every badge; they derive the time share from getPendingSessions/getPendingChangeRequests.

/**
 * Get pending sessions (entries grouped as pairs with user profile info)
 */
export async function getPendingSessions(organizationId?: string): Promise<GetPendingSessionsResult> {
  try {
    const parsed = optionalOrganizationIdSchema.safeParse(organizationId);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const user = await getAuthenticatedUser();
    if (!user) {
      return { success: false, error: 'not_authenticated' };
    }

    const orgId = parsed.data ?? (await getCurrentOrgId(user.id));
    if (!orgId) {
      return { success: false, error: 'no_active_org' };
    }

    const callerRole = await verifyCurrentMembership(orgId);
    if (!callerRole) {
      return { success: false, error: 'not_a_member' };
    }

    // A failed read must not look like an empty queue.
    const responsibilityState = await loadResponsibilityRuntimeState(orgId);
    if (!responsibilityState) return { success: false, error: 'responsibility_load_failed' };
    const responsibilityHolder = findEffectiveResponsibilityHolder(responsibilityState, {
      responsibility: 'time_approval',
      actorUserId: user.id,
    });
    if (!responsibilityHolder) {
      return { success: true, sessions: [] };
    }

    return await readPendingSessionQueue({
      admin: createSupabaseAdminClient(),
      organizationId: orgId,
      holder: responsibilityHolder,
      roleByUser: responsibilityState.roleByUser,
    });
  } catch (error) {
    logError('Unexpected error in getPendingSessions:', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** Resolve the card again before reading its person's day. Never send another block to a delegate. */
export async function getPendingSessionDetails(
  entries: BlockEdit['entries'],
): Promise<ActionResult<{ blocks: (InteractiveCalendarSession & { jobTitle: string | null })[] }>> {
  try {
    const parsed = saveEntryBlockInputSchema.shape.entries.safeParse(entries);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    const { orgId, role, userId } = caller.context;
    const queue = await getPendingSessions(orgId);
    if (!queue.success) return queue;
    const session = queue.sessions.find((item) => item.id === parsed.data[0]?.id);
    if (
      !session ||
      session.entryIds.length !== parsed.data.length ||
      session.entryIds.some((id, index) => id !== parsed.data[index]?.id)
    ) {
      return { success: false, error: 'stale_version' };
    }
    const admin = createSupabaseAdminClient();
    const canReadDay = canViewEntries(role, session.userId, userId);
    const submitted = submittedEntries(session);
    const instants = submitted.map((entry) => correctionDayOwner(entry).getTime());
    const [day, settings, proposals] = await Promise.all([
      readDaysOfEntries(admin, orgId, submitted),
      readOrganizationSettings(orgId),
      // A reassignment can propose work for this person on another person's request.
      canReadDay
        ? readProvisionalTimeCorrectionProjection(caller.context, {
            from: getLocalDayStart(new Date(Math.min(...instants))).toISOString(),
            to: getLocalDayEnd(new Date(Math.max(...instants))).toISOString(),
          })
        : null,
    ]);
    if (!day || !settings) return { success: false, error: 'fetch_failed' };
    if (
      !parsed.data.every(({ id, version }) =>
        day.some((entry) => entry.id === id && entry.status === 'pending' && entry.updatedAt === version),
      )
    )
      return { success: false, error: 'stale_version' };
    const recorded = correctedBreaksAsTheyCount(day);
    const blocks = approvalBlocks(session, recorded, settings);
    if (!blocks.length) return { success: false, error: 'stale_version' };
    const primaryJob = session.clockIn?.jobId ?? session.clockOut?.jobId;
    const jobIds = blocks.flatMap(({ jobId }) => (jobId && jobId !== primaryJob ? [jobId] : []));
    const titles = await readApprovalJobTitles(admin, orgId, [...new Set(jobIds)]);
    if (!titles) return { success: false, error: 'fetch_failed' };
    if (primaryJob && session.jobTitle) titles.set(primaryJob, session.jobTitle);
    // The projected day's last entry sets its rule. No proposal becomes an editable boundary.
    const extra = proposals?.entries.filter((entry) => entry.userId === session.userId);
    if (extra?.length) {
      const calendar = approvalBlocks(session, [...recorded, ...extra], settings);
      for (const block of blocks) {
        const shown = calendar.find((item) => item.calendarBlockId === block.calendarBlockId);
        if (!shown?.breakPolicy) continue;
        if (shown.breakPolicy.breakMode === 'automatic') block.breaks = shown.breaks ?? [];
        // Drop synthetic breaks so the dialog derives manual ones from the recorded source entries.
        else if (block.breakPolicy?.breakMode === 'automatic') block.breaks = [];
        block.breakPolicy = shown.breakPolicy;
        block.breakDayPosition = shown.breakDayPosition;
      }
    }
    return {
      success: true,
      blocks: blocks.map((block) => ({
        ...(canReadDay ? block : limitedApprovalBlock(block)),
        jobTitle: block.jobId ? (titles.get(block.jobId) ?? null) : null,
      })),
    };
  } catch (error) {
    logError('getPendingSessionDetails failed', error);
    return { success: false, error: 'unexpected_error' };
  }
}

// ============================================
// Change Request Actions
// ============================================

/**
 * Get pending change requests for the organization (admin only)
 */
export async function getPendingChangeRequests(organizationId?: string): Promise<GetChangeRequestsResult> {
  try {
    const parsed = optionalOrganizationIdSchema.safeParse(organizationId);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const user = await getAuthenticatedUser();
    if (!user) {
      return { success: false, error: 'not_authenticated' };
    }

    const orgId = parsed.data ?? (await getCurrentOrgId(user.id));
    if (!orgId) {
      return { success: false, error: 'no_active_org' };
    }

    const callerRole = await verifyCurrentMembership(orgId);
    if (!callerRole) {
      return { success: false, error: 'not_a_member' };
    }

    if (!canAdminister(callerRole)) {
      return { success: false, error: 'not_authorized' };
    }

    return await readPendingChangeRequestQueue({ admin: createSupabaseAdminClient(), organizationId: orgId });
  } catch (error) {
    logError('Unexpected error in getPendingChangeRequests:', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** The refusals of decide_entry_change_request (migration 20261004180400): each message is an action failure code. */
const CHANGE_REQUEST_DECISION_REFUSALS: ReadonlySet<string> = new Set([
  'invalid_input',
  'request_not_found',
  'not_a_member',
  'not_authorized',
  'request_already_reviewed',
]);

/**
 * Review a change request (edit or delete) from a manager.
 *
 * IMMEDIATE EFFECT MODEL:
 * - Edits are applied immediately when requested, original_timestamp stores the pre-edit value
 * - Deletes mark entries as 'pending_delete' immediately
 *
 * On approval:
 * - Edit: Nothing to do, the edit is already applied
 * - Delete: Actually delete the entries (they're currently marked pending_delete)
 *
 * On rejection:
 * - Edit: Revert timestamp to original_timestamp
 * - Delete: Restore entries to 'approved' status
 */
export async function reviewChangeRequest(
  rawRequestId: string,
  rawAction: 'approve' | 'reject',
): Promise<ReviewChangeRequestResult> {
  try {
    const parsed = reviewChangeRequestInputSchema.safeParse({ requestId: rawRequestId, action: rawAction });
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const { requestId, action } = parsed.data;
    const user = await getAuthenticatedUser();
    if (!user) {
      return { success: false, error: 'not_authenticated' };
    }

    const admin = createSupabaseAdminClient();

    // tenant-scope: by-id-then-verified — the caller must be an admin of the request's organization, and the decision function is scoped to that organization.
    const { data: request, error: requestError } = await admin
      .from('entry_change_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (requestError) {
      logReadFailure('reviewChangeRequest: request read failed', requestError);
      return { success: false, error: 'fetch_failed' };
    }
    if (!request) {
      return { success: false, error: 'request_not_found' };
    }

    const callerRole = await verifyCurrentMembership(request.organization_id);
    if (!callerRole) {
      return { success: false, error: 'not_a_member' };
    }

    if (!canAdminister(callerRole)) {
      return { success: false, error: 'not_authorized' };
    }

    // Check request is still pending
    if (request.status !== 'pending') {
      return { success: false, error: 'request_already_reviewed' };
    }

    // Every decision except approving an already applied edit writes the entries.
    const writesEntries = action === 'reject' || request.change_type === 'delete';
    if (
      writesEntries &&
      (await entriesTouchClosedTimePeriod(
        admin,
        request.organization_id,
        [request.entry_id, request.paired_entry_id],
        [request.original_timestamp],
      ))
    ) {
      return { success: false, error: 'period_closed' };
    }

    // One transaction: the function re-checks the request and the caller's
    // role under lock, records the decision and applies it to the entries, or
    // changes nothing.
    const { data: updatedRequest, error: decisionError } = await admin.rpc(
      'decide_entry_change_request',
      rpcArgs('decide_entry_change_request', {
        p_actor_id: user.id,
        p_organization_id: request.organization_id,
        p_request_id: requestId,
        p_decision: action,
      }),
    );
    if (decisionError) {
      if (CHANGE_REQUEST_DECISION_REFUSALS.has(decisionError.message)) {
        return { success: false, error: decisionError.message };
      }
      return {
        success: false,
        error: timeWriteFailure(
          'reviewChangeRequest: decide_entry_change_request failed',
          decisionError,
          'update_failed',
        ),
      };
    }

    return { success: true, request: toChangeRequest(updatedRequest) };
  } catch (error) {
    logError('Unexpected error in reviewChangeRequest:', error);
    return { success: false, error: 'unexpected_error' };
  }
}

// ============================================
// Calendar Visualization Helpers
// ============================================

/**
 * Get pending change requests for a list of entry IDs
 * Used for calendar visualization to show edit/delete diffs
 */
export async function getChangeRequestsForEntries(
  entryIds: string[],
): Promise<{ success: true; requests: ChangeRequest[] } | ActionFailure> {
  const parsed = calendarEntryIdListSchema.safeParse(entryIds);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const persistedEntryIds = [...new Set(parsed.data)].filter(isUuid);
  if (persistedEntryIds.length === 0) {
    return { success: true, requests: [] };
  }

  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return { success: false, error: 'not_authenticated' };
    }

    // Caller-supplied entry IDs are a filter, not an authorization: only
    // organizations the caller belongs to are queried, and employees see only
    // requests they raised or that concern their own entries (SI-002).
    const memberships = await getCachedMemberships(user.id);
    if (memberships.length === 0) {
      return { success: true, requests: [] };
    }
    const roleByOrganization = new Map(memberships.map((membership) => [membership.orgId, membership.role]));

    const admin = createSupabaseAdminClient();

    const { requests, entryOwnerById, error } = await readPendingChangeRequestData(admin, persistedEntryIds, [
      ...roleByOrganization.keys(),
    ]);
    if (error) {
      logError('Error fetching change requests for entries');
      return { success: false, error: 'fetch_failed' };
    }

    const visible = requests.filter((request) =>
      canViewChangeRequest(
        {
          organizationId: request.organization_id,
          requestedBy: request.requested_by,
          entryUserId: entryOwnerById.get(request.entry_id) ?? null,
        },
        { userId: user.id, roleByOrganization },
      ),
    );

    return {
      success: true,
      requests: visible.map(toChangeRequest),
    };
  } catch (error) {
    logError('Unexpected error in getChangeRequestsForEntries:', error);
    return { success: false, error: 'unexpected_error' };
  }
}
