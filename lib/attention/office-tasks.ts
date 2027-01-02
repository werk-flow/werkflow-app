import 'server-only';

// The office and approval task derivations behind the attention Server
// Actions in `./actions`. Each reads its owning domain through that domain's
// own loader or the caller's organization, and never mutates state.

import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import type { ActionContext } from '@/lib/org/action-context';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { formatBerlinTime } from '@/lib/utils';
import { formatProfileName } from '@/lib/members/profile-name';
import { getPendingChangeRequests, getPendingSessions } from '@/lib/time-tracking/review-actions';
import type { PendingSession } from '@/lib/time-tracking/types';
import { readCorrectionRequestList } from '@/lib/time-corrections/request-list';
import { TIME_CORRECTION_KIND_LABELS } from '@/lib/time-corrections/types';
import { readInBatches } from '@/lib/supabase/query-batches';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import { getPendingVacationRequestsForApprover } from '@/lib/vacation/actions';
import { loadResponsibilityRuntimeState } from '@/lib/responsibilities/server';
import { readPendingJoinRequests } from '@/lib/org/join-requests';
import {
  FOLLOW_UP_ATTENTION_CAPACITY,
  openSinceDaysAt,
  selectFollowUpAttentionRows,
  showsOverdueCallback,
  type FollowUpAttentionCandidate,
} from './resolution';
import { escalatesCallbackToAdmin } from './owner-exceptions';
import type { AttentionFirstSets } from './first-sets';
import type { AttentionTask } from './types';
import { canAdminister } from '@/lib/org/can-administer';

// No loader runs for an empty queue. Each still decides itself which of the
// waiting rows its caller may decide.
const NOTHING_WAITS = Promise.resolve({ success: true as const, sessions: [], requests: [] });

/**
 * The vacation requests the caller may decide. Their loader asks for the shared responsibilities only
 * after its other reads, and takes a failed read of them for "not responsible": so that read starts
 * beside the loader, and its failure is caught here.
 */
async function readVacationQueue(context: ActionContext) {
  const [queue, responsibilities] = await Promise.all([
    getPendingVacationRequestsForApprover(),
    loadResponsibilityRuntimeState(context.orgId),
  ]);
  return responsibilities ? queue : { success: false as const };
}

// Tasks need the same review rights as the approval cards, but no activity times.
function readCorrectionQueue(context: ActionContext) {
  return readCorrectionRequestList({
    organizationId: context.orgId,
    callerUserId: context.userId,
    callerRole: context.role,
    filter: { status: 'submitted' },
  });
}

function unavailableQueue(error: unknown) {
  logReadFailure('Failed to load approval queue', error);
  return { success: false as const };
}

function sessionTime({ clockIn, clockOut, breaks }: PendingSession): string | null {
  if (clockIn && clockOut)
    return `${formatBerlinTime(clockIn.timestamp)}–${formatBerlinTime(clockOut.timestamp)}`;
  if (clockIn) return `Einstempeln: ${formatBerlinTime(clockIn.timestamp)}`;
  if (clockOut) return `Ausstempeln: ${formatBerlinTime(clockOut.timestamp)}`;
  const [entry] = breaks;
  if (!entry) return null;
  return `${entry.entryType === 'break_start' ? 'Pausenbeginn' : 'Pausenende'}: ${formatBerlinTime(entry.timestamp)}`;
}

export async function deriveApprovalTasks(
  context: ActionContext,
  { approvals, office }: Pick<AttentionFirstSets, 'approvals' | 'office'>,
): Promise<{ tasks: AttentionTask[]; missingSets: string[] }> {
  const tasks: AttentionTask[] = [];
  const missingSets: string[] = [];
  // Independent authorized readers share no intermediate result. Run them
  // together so badges do not queue four database round trips before counting.
  const [sessionsResult, changeRequestsResult, correctionsResult, vacationResult] = await Promise.all([
    approvals?.time_entries_wait ? getPendingSessions(context.orgId).catch(unavailableQueue) : NOTHING_WAITS,
    canAdminister(context.role) && office?.change_requests_wait
      ? getPendingChangeRequests(context.orgId).catch(unavailableQueue)
      : NOTHING_WAITS,
    approvals?.time_corrections_wait ? readCorrectionQueue(context).catch(unavailableQueue) : NOTHING_WAITS,
    approvals?.vacations_wait ? readVacationQueue(context).catch(unavailableQueue) : NOTHING_WAITS,
  ]);
  const businessToday = getBusinessTodayIso();

  // Pending time sessions: getPendingSessions resolves the caller's
  // time_approval responsibility itself and returns [] for non-holders.
  if (sessionsResult.success) {
    for (const session of sessionsResult.sessions) {
      tasks.push({
        sourceType: 'time_session_approval',
        sourceId: session.id,
        personName: [session.firstName, session.lastName].filter(Boolean).join(' ') || 'Unbekannt',
        date: session.date,
        time: sessionTime(session),
        jobTitle: session.jobTitle,
        openSinceDays: openSinceDaysAt(session.createdAt, businessToday),
      });
    }
  } else {
    missingSets.push('time_entries_wait');
  }

  // Pending change requests remain the admin recovery surface (P1-05).
  if (canAdminister(context.role)) {
    if (changeRequestsResult.success) {
      for (const request of changeRequestsResult.requests) {
        tasks.push({
          sourceType: 'time_change_request_approval',
          sourceId: request.id,
          personName:
            [request.requesterFirstName, request.requesterLastName].filter(Boolean).join(' ') || 'Unbekannt',
          requestType: request.changeType === 'delete' ? 'delete' : 'edit',
          openSinceDays: openSinceDaysAt(request.createdAt, businessToday),
        });
      }
    } else {
      missingSets.push('change_requests_wait');
    }
  }

  if (correctionsResult.success) {
    for (const request of correctionsResult.requests) {
      if (!request.canReview || request.status !== 'submitted') continue;
      tasks.push({
        sourceType: 'time_correction_approval',
        sourceId: request.id,
        personName: request.subjectName,
        correctionLabel: TIME_CORRECTION_KIND_LABELS[request.kind],
        stateVersion: String(request.currentRevision),
        openSinceDays: openSinceDaysAt(request.revision.createdAt, businessToday),
      });
    }
  } else {
    missingSets.push('time_corrections_wait');
  }

  // Pending vacation requests: the approver loader filters per target through
  // leave_approval at derivation time (four eyes included).
  if (vacationResult.success) {
    for (const item of vacationResult.requests) {
      tasks.push({
        sourceType: 'vacation_request_approval',
        sourceId: item.request.id,
        personName: item.personName,
        startDate: item.request.startDate,
        endDate: item.request.endDate,
        dayPortion: item.request.dayPortion,
        totalDays: item.totalDays,
        openSinceDays: openSinceDaysAt(item.request.createdAt, businessToday),
      });
    }
  } else {
    missingSets.push('vacations_wait');
  }

  return { tasks, missingSets };
}

export async function deriveOpenRequestTasks(
  context: ActionContext,
  { office }: Pick<AttentionFirstSets, 'office'>,
): Promise<{ tasks: AttentionTask[]; failed: boolean }> {
  // Open client requests are an office surface; employees never see them.
  const rows = office?.requests ?? [];
  if (rows.length === 0) return { tasks: [], failed: false };
  const admin = createSupabaseAdminClient();

  const assigneeIds = [
    ...new Set(rows.map((row) => row.assigned_to).filter((id): id is string => Boolean(id))),
  ];
  const profilesResult = await readInBatches(assigneeIds, (batch) =>
    admin
      .from('profiles')
      .select('id, first_name, last_name, email')
      .in('id', [...batch]),
  );
  if (profilesResult.error) {
    logError('Failed to load request assignee profiles', profilesResult.error);
    return { tasks: [], failed: true };
  }
  const profileById = new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile]));
  const profileName = (userId: string | null): string | null => {
    const profile = userId ? profileById.get(userId) : undefined;
    return profile ? formatProfileName(profile) : null;
  };

  // For the viewer whose task it is, an overdue callback replaces the
  // request's open task. An open task names the deadline at which it would.
  const businessToday = getBusinessTodayIso();
  const tasks: AttentionTask[] = rows.map((row) => {
    const viewersCallback =
      row.callback_due_at !== null &&
      showsOverdueCallback(
        { assignedTo: row.assigned_to, ownerIsManager: row.owner_is_manager },
        context.userId,
      )
        ? row.callback_due_at
        : null;
    // Past the owner start's threshold, Admin gets another manager's overdue
    // callback too. Its deadline has passed, so the open task names none.
    const overdueCallback =
      viewersCallback ??
      (row.callback_due_at !== null &&
      escalatesCallbackToAdmin(context.role, row.callback_due_at, businessToday)
        ? row.callback_due_at
        : null);
    return row.callback_overdue && overdueCallback !== null
      ? {
          sourceType: 'client_request_callback_overdue',
          sourceId: row.id,
          requestNumber: row.request_number,
          summary: row.summary,
          urgency: row.urgency,
          callbackDueAt: overdueCallback,
          ownerName: row.assigned_to ? (profileName(row.assigned_to) ?? 'Nicht verfügbar') : null,
          ownerUnavailable: row.assigned_to !== null && !row.owner_is_manager,
          assignedToMe: row.assigned_to === context.userId,
        }
      : {
          sourceType: 'client_request_open',
          sourceId: row.id,
          requestNumber: row.request_number,
          summary: row.summary,
          status: row.status,
          urgency: row.urgency,
          receivedAt: row.received_at,
          openSinceDays: openSinceDaysAt(row.received_at, businessToday),
          assigneeName: profileName(row.assigned_to),
          assignedToMe: row.assigned_to === context.userId,
          callbackDueAt: viewersCallback,
        };
  });

  return { tasks, failed: false };
}

export async function deriveFollowUpTasks(
  context: ActionContext,
  { office }: Pick<AttentionFirstSets, 'office'>,
): Promise<{ tasks: AttentionTask[]; failed: boolean }> {
  if (!office) return { tasks: [], failed: false };
  // The visibility rule: own follow-ups plus those of owners who are no longer managers.
  const selection = selectFollowUpAttentionRows(
    context.role,
    context.userId,
    office.follow_ups,
    new Set(office.manager_user_ids),
    FOLLOW_UP_ATTENTION_CAPACITY,
  );
  if (selection.capacityExceeded) {
    logReadFailure('deriveFollowUpTasks: follow-up window exceeded its capacity', {
      code: 'follow_up_capacity_exceeded',
    });
    return { tasks: [], failed: true };
  }
  const visibleRows = selection.rows;
  if (visibleRows.length === 0) return { tasks: [], failed: false };

  const references = await readFollowUpReferences(createSupabaseAdminClient(), context.orgId, visibleRows);
  if (!references) return { tasks: [], failed: true };
  return toFollowUpTasks(visibleRows, references);
}

type FollowUpAttentionRow = FollowUpAttentionCandidate & { ownerUnavailable: boolean };

/** The customer name and owner profile of each visible follow-up; null when a read failed. */
async function readFollowUpReferences(
  admin: AdminClient,
  organizationId: string,
  visibleRows: FollowUpAttentionRow[],
) {
  const clientIds = [...new Set(visibleRows.map((row) => row.client_id))];
  const ownerIds = [...new Set(visibleRows.map((row) => row.owner_user_id))];
  const [clientsResult, profilesResult] = await Promise.all([
    readInBatches(clientIds, (batch) =>
      admin
        .from('clients')
        .select('id,name')
        .eq('organization_id', organizationId)
        .in('id', [...batch]),
    ),
    readInBatches(ownerIds, (batch) =>
      admin
        .from('profiles')
        .select('id,first_name,last_name,email')
        .in('id', [...batch]),
    ),
  ]);
  if (clientsResult.error || profilesResult.error) {
    logError('Failed to resolve follow-up attention references', clientsResult.error ?? profilesResult.error);
    return null;
  }

  return {
    clientNameById: new Map((clientsResult.data ?? []).map((client) => [client.id, client.name])),
    profileById: new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile])),
  };
}

function toFollowUpTasks(
  visibleRows: FollowUpAttentionRow[],
  { clientNameById, profileById }: NonNullable<Awaited<ReturnType<typeof readFollowUpReferences>>>,
): { tasks: AttentionTask[]; failed: boolean } {
  const tasks: AttentionTask[] = [];
  for (const row of visibleRows) {
    const clientName = clientNameById.get(row.client_id);
    if (!clientName) {
      logError('Follow-up attention task has no accessible customer');
      return { tasks: [], failed: true };
    }
    const owner = profileById.get(row.owner_user_id) ?? null;
    tasks.push({
      sourceType: 'client_follow_up',
      sourceId: row.id,
      clientId: row.client_id,
      clientName,
      title: row.title,
      dueAt: row.due_at,
      ownerName: owner ? formatProfileName(owner) : 'Nicht verfügbar',
      ownerUnavailable: row.ownerUnavailable,
    });
  }

  return { tasks, failed: false };
}

// Open join requests are decided by Admin and Büro in the Mitarbeiter area.
export async function deriveJoinRequestTasks(
  context: ActionContext,
  { office }: Pick<AttentionFirstSets, 'office'>,
): Promise<{ tasks: AttentionTask[]; failed: boolean }> {
  if (!office?.join_requests_wait) return { tasks: [], failed: false };
  const result = await readPendingJoinRequests(context.orgId);
  if (!result.success) return { tasks: [], failed: true };
  return {
    tasks: result.requests.map((request) => ({
      sourceType: 'organization_join_request',
      sourceId: request.id,
      personName: request.name,
      email: request.email,
    })),
    failed: false,
  };
}
