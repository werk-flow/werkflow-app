import 'server-only';
import { logError } from '@/lib/logging';
import type { AdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import type { Tables } from '@werkflow/database-types';
import { enteredTimeThatCounts } from '@/lib/time-corrections/entered-time';
import { loadPersonCorrections, readRecordByUser } from '@/lib/time-corrections/person-corrections';
import { correctionsReadFrom } from '@/lib/time-corrections/projection';
import { readCorrectionTimelineRevision } from '@/lib/time-corrections/timeline-server';
import { getDayBounds, getUserEntriesForDay } from './action-access';
import { sessionNeedsRecovery } from './canonical-clock-state';
import { hashTimeTransitionRequest } from './transition-hash';
import { toTimeEntries } from './types';

// The writes of clockOutBeforeSignOut (clock-state-actions.ts), for the
// signed-in user the caller resolved: the end of one open session, recovered
// first when the database asks for that, and the end of a day that only an
// entry holds open.

// As for a manual entry, another person's write can advance the organization's revision.
const SAVE_TRIES = 4;

type OpenSession = Pick<
  Tables<'time_sessions'>,
  'id' | 'organization_id' | 'version' | 'status' | 'started_at'
>;

function getTransitionOutcome(value: unknown): string | null {
  if (!value || typeof value !== 'object' || !('outcome' in value)) return null;
  return typeof value.outcome === 'string' ? value.outcome : null;
}

function getTransitionVersion(value: unknown): number | null {
  if (!value || typeof value !== 'object' || !('version' in value)) return null;
  return typeof value.version === 'number' ? value.version : null;
}

/** Whether the session ended; a failure is logged and leaves the session open. */
export async function endSessionBeforeSignOut(
  admin: AdminClient,
  userId: string,
  session: OpenSession,
): Promise<boolean> {
  const operationId = crypto.randomUUID();
  const action = sessionNeedsRecovery(session, new Date()) ? 'recover_end' : 'end';
  const requestHash = hashTimeTransitionRequest({
    organizationId: session.organization_id,
    action,
    expectedSessionId: session.id,
    expectedVersion: session.version,
    selection: null,
    acknowledgeLong: action === 'recover_end',
  });
  const transitionArgs = rpcArgs('transition_time_activity', {
    p_organization_id: session.organization_id,
    p_actor_id: userId,
    p_operation_id: operationId,
    p_request_hash: requestHash,
    p_action: action,
    p_expected_session_id: session.id,
    p_expected_version: session.version,
    p_acknowledge_long: action === 'recover_end',
  });
  let { data: transitionResult, error } = await admin.rpc('transition_time_activity', transitionArgs);
  if (error) {
    logError('Error ending canonical session before sign-out:', error);
    return false;
  }
  if (getTransitionOutcome(transitionResult) === 'recovery_required') {
    const recoveryOperationId = crypto.randomUUID();
    const recoveryExpectedVersion = getTransitionVersion(transitionResult) ?? session.version;
    const recoveryRequestHash = hashTimeTransitionRequest({
      organizationId: session.organization_id,
      action: 'recover_end',
      expectedSessionId: session.id,
      expectedVersion: recoveryExpectedVersion,
      selection: null,
      acknowledgeLong: true,
    });
    const recoveryResult = await admin.rpc('transition_time_activity', {
      ...transitionArgs,
      p_operation_id: recoveryOperationId,
      p_request_hash: recoveryRequestHash,
      p_action: 'recover_end',
      p_expected_version: recoveryExpectedVersion,
      p_acknowledge_long: true,
    });
    transitionResult = recoveryResult.data;
    error = recoveryResult.error;
  }
  if (error || getTransitionOutcome(transitionResult) !== 'ended') {
    logError(
      'Canonical session remained open before sign-out:',
      error ?? getTransitionOutcome(transitionResult),
    );
    return false;
  }
  return true;
}

/**
 * Whether an entry holds the person's day open, read as the clock shows it: an
 * approved correction can have ended it. A suspended person keeps their
 * corrections, so the employee record is the one they hold, not the one their
 * access names. Null when a read fails.
 */
async function isEntryDayOpen(
  admin: AdminClient,
  scope: { organizationId: string; userId: string },
  now: Date,
): Promise<boolean | null> {
  const { organizationId, userId } = scope;
  const { start, end } = getDayBounds(now);
  try {
    const [rows, applications] = await Promise.all([
      getUserEntriesForDay(admin, userId, organizationId, now),
      loadPersonCorrections(admin, {
        organizationId,
        userId,
        employeeRecordId: readRecordByUser(admin, organizationId, [userId]).then(
          (recordByUser) => recordByUser.get(userId) ?? null,
        ),
        from: correctionsReadFrom(start.toISOString()),
        to: end.toISOString(),
      }),
    ]);
    if (!rows) return null;
    return enteredTimeThatCounts(scope, [{ applications }]).clock(toTimeEntries(rows), now).currentState
      .isClockedIn;
  } catch (error) {
    logError('Error reading the corrected day before sign-out:', error);
    return null;
  }
}

/**
 * Ends the person's day in one organization whose start is only an entry. The
 * database refuses the end when any time changed since the day was read, so
 * each try reads the day again and an end saved by somebody else stays the
 * only one. A failure is logged and may leave the day open.
 */
export async function endEntryDayBeforeSignOut(
  admin: AdminClient,
  userId: string,
  organizationId: string,
): Promise<'ended' | 'already_ended' | 'failed'> {
  for (let attempt = 1; attempt <= SAVE_TRIES; attempt += 1) {
    // Read before the day. A competing save must invalidate the day we checked.
    const timeline = await readCorrectionTimelineRevision(organizationId);
    if (!timeline.success) return 'failed';
    // One instant for the day and its end, so that midnight cannot fall between them.
    const now = new Date();
    const open = await isEntryDayOpen(admin, { organizationId, userId }, now);
    if (open === null) return 'failed';
    if (!open) return 'already_ended';

    const { data: endId, error } = await admin.rpc('insert_sign_out_clock_out', {
      p_actor_id: userId,
      p_organization_id: organizationId,
      p_timeline_revision: timeline.revision,
      p_timestamp: now.toISOString(),
    });
    // An answer without the new entry is no proof of an end.
    if (!error && endId) return 'ended';
    if (error?.code === 'P0001' && error.message === 'timeline_changed') continue;
    logError('Error inserting clock_out before sign-out:', error);
    return 'failed';
  }
  logError('No clock_out before sign-out: the time of the organization changed during every try');
  return 'failed';
}
