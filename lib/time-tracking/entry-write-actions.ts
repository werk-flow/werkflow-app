'use server';
import { loggedRead, logReadFailure } from '@/lib/data/read-request-cache';
import { revalidatePath } from 'next/cache';
import { logError } from '@/lib/logging';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { readCorrectionTimelineRevision } from '@/lib/time-corrections/timeline-server';
import { getAuthenticatedUser } from '@/lib/data/cached';
import { uuidSchema } from '@/lib/validation/uuid';
import { addManualEntryInputSchema, recordingTimeLimit } from './action-schemas';
import {
  type AddManualEntryParams,
  type AddManualEntryResult,
  type WithdrawSubmissionResult,
  toTimeEntries,
} from './types';
import { canAddEntriesFor } from './helpers';
import { timeEntryBatchFailure, timeWriteFailure, touchesClosedTimePeriod } from './closed-periods';
import { getDayBounds, verifyCurrentMembership } from './action-access';
import { groupPendingEntries } from './pending-sessions';
import { stageManualEntries } from './manual-entry-staging';

// The Server Actions that write time entries by hand: „Zeit nachtragen“ and its withdrawal.

// As for a calendar save, another person's write can advance the organization's revision.
const SAVE_TRIES = 4;

function manualEntryInsertFailure(error: { message: string } | null): string {
  if (error?.message === 'manual_entry_job_not_assigned') return 'job_not_assigned';
  if (error?.message === 'target_not_a_member' || error?.message === 'not_authorized') return error.message;
  return timeWriteFailure('Error inserting manual entries:', error, 'insert_failed');
}

// separate-writes: one-write-retried — timeline_changed and working_in_other_org roll back the whole insert. Each try checks the new day.
export async function addManualEntry(rawParams: AddManualEntryParams): Promise<AddManualEntryResult> {
  try {
    const parsed = addManualEntryInputSchema.safeParse(rawParams);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const params = parsed.data;
    const user = await getAuthenticatedUser();
    if (!user) {
      return { success: false, error: 'not_authenticated' };
    }

    const { organizationId, targetUserId, entries } = params;

    const [firstEntry] = entries;
    if (!firstEntry) return { success: false, error: 'validation_failed' };

    const callerRole = await verifyCurrentMembership(organizationId);
    if (!callerRole) {
      return { success: false, error: 'not_a_member' };
    }

    const admin = createSupabaseAdminClient();

    const { data: targetMember, error: targetMemberError } = await loggedRead(
      'addManualEntry: organization_members read failed',
      admin
        .from('organization_members')
        .select('role')
        .eq('user_id', targetUserId)
        .eq('organization_id', organizationId)
        .maybeSingle(),
    );
    if (targetMemberError) return { success: false, error: 'load_failed' };
    if (!targetMember) return { success: false, error: 'target_not_a_member' };

    const targetRole = targetMember.role;

    if (!canAddEntriesFor(callerRole, targetRole, user.id, targetUserId)) {
      return { success: false, error: 'not_authorized' };
    }
    const entryTimestamps = entries.map((entry) => entry.timestamp);
    if (entryTimestamps.some(recordingTimeLimit())) return { success: false, error: 'recorded_time_too_old' };
    // A closed month gains no entries; the database refuses them as well.
    if (await touchesClosedTimePeriod(admin, organizationId, entryTimestamps)) {
      return { success: false, error: 'period_closed' };
    }

    let workingElsewhere = false;
    for (let attempt = 1; attempt <= SAVE_TRIES; attempt += 1) {
      // Read before staging. A competing save must invalidate the day we checked.
      const timeline = await readCorrectionTimelineRevision(organizationId);
      if (!timeline.success) return { success: false, error: 'load_failed' };
      const staged = await stageManualEntries(admin, {
        params,
        day: new Date(firstEntry.timestamp),
        callerRole,
        callerId: user.id,
        targetRole,
      });
      if ('refusal' in staged) return staged.refusal;

      // unpaged-read: capped — the input schema and the function accept at most two entries, and it answers with those rows.
      const { data, error } = await admin.rpc('insert_manual_time_entries', {
        p_actor_id: user.id,
        p_actor_role: callerRole,
        p_organization_id: organizationId,
        p_user_id: targetUserId,
        p_timeline_revision: timeline.revision,
        p_status: staged.status,
        p_entries: staged.entries.map((entry) => ({
          entry_type: entry.entryType,
          timestamp: new Date(entry.timestamp).toISOString(),
          job_id: entry.jobId,
        })),
      });
      // A start elsewhere since the check: the next try reads it and decides whether the caller learns its name.
      workingElsewhere = error?.code === 'P0001' && error.message === 'working_in_other_org';
      if (workingElsewhere || (error?.code === 'P0001' && error.message === 'timeline_changed')) continue;
      if (error || data?.length !== entries.length)
        return { success: false, error: manualEntryInsertFailure(error) };

      revalidatePath('/zeiterfassung');
      return { success: true, entries: toTimeEntries(data) };
    }
    return { success: false, error: workingElsewhere ? 'working_in_other_org' : 'insert_failed' };
  } catch (error) {
    logError('Unexpected error in addManualEntry:', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * The ids of the pending manual submission that holds the entry: the
 * author's own pending manual entries of its Berlin day, grouped as the
 * approvers see them (pending-sessions.ts). Null when the read fails, is
 * cut off, or no longer holds the entry.
 */
async function pendingSubmissionEntryIds(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  organizationId: string,
  entry: { id: string; user_id: string; timestamp: string },
): Promise<string[] | null> {
  const { start, end } = getDayBounds(new Date(entry.timestamp));
  const { data, error } = await readCompleteRows(
    (from, to) =>
      admin
        .from('time_entries')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('user_id', entry.user_id)
        .eq('status', 'pending')
        .eq('is_manual', true)
        .gte('timestamp', start.toISOString())
        .lte('timestamp', end.toISOString())
        .order('timestamp')
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (error) {
    logReadFailure('withdrawPendingSubmission: time_entries read failed', error);
    return null;
  }
  // The entry was read as pending a moment ago: a day read without it is incomplete.
  const group = groupPendingEntries(data).find((candidate) =>
    candidate.entries.some((row) => row.id === entry.id),
  );
  return group ? group.entries.map((row) => row.id) : null;
}

/**
 * Withdraws the caller's own pending manual submission that holds the entry,
 * before an approver decides it. Only its author withdraws it; the database
 * removes the entries and records the withdrawal in one transaction.
 */
export async function withdrawPendingSubmission(rawEntryId: string): Promise<WithdrawSubmissionResult> {
  try {
    const parsed = uuidSchema.safeParse(rawEntryId);
    if (!parsed.success) return { success: false, error: 'invalid_input' };
    const user = await getAuthenticatedUser();
    if (!user) return { success: false, error: 'not_authenticated' };

    const admin = createSupabaseAdminClient();
    // tenant-scope: by-id-then-verified — the caller's membership in the entry's organization is verified next, and the withdrawal filters by that organization.
    const { data: entry, error: entryError } = await admin
      .from('time_entries')
      .select('id, organization_id, user_id, timestamp, status, is_manual')
      .eq('id', parsed.data)
      .maybeSingle();
    if (entryError) return { success: false, error: 'load_failed' };
    if (!entry) return { success: false, error: 'entry_not_found' };

    const callerRole = await verifyCurrentMembership(entry.organization_id);
    if (!callerRole) {
      return { success: false, error: 'not_a_member' };
    }
    if (entry.user_id !== user.id) return { success: false, error: 'not_authorized' };
    if (entry.status !== 'pending' || !entry.is_manual) return { success: false, error: 'entry_not_pending' };

    const entryIds = await pendingSubmissionEntryIds(admin, entry.organization_id, entry);
    if (!entryIds) return { success: false, error: 'load_failed' };

    const { data: withdrawn, error: withdrawError } = await admin.rpc('withdraw_pending_time_entries', {
      p_actor_id: user.id,
      p_organization_id: entry.organization_id,
      p_entry_ids: entryIds,
    });
    if (withdrawError) {
      return timeEntryBatchFailure('Error withdrawing entries:', withdrawError, 'withdraw_failed');
    }

    revalidatePath('/zeiterfassung');
    return { success: true, withdrawn: withdrawn ?? entryIds.length };
  } catch (error) {
    logError('Unexpected error in withdrawPendingSubmission:', error);
    return { success: false, error: 'unexpected_error' };
  }
}
