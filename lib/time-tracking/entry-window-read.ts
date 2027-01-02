import 'server-only';

import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { correctedEntriesInWindow } from '@/lib/time-corrections/projection';
import type { ProvisionalTimeCorrectionProjection } from '@/lib/time-corrections/provisional-projection-read';
import { boundaryOf, type TimeCorrectionApplicationProjection } from '@/lib/time-corrections/types';
import { readWindowProjections } from './entry-window-projections';
import { canViewEntries } from './helpers';
import {
  type GetTimeEntriesResult,
  type TimeEntry,
  type TimeEntryRow,
  type TimeEntryStatus,
  toTimeEntries,
} from './types';
import { windowReadEnd } from './work-sessions';

// The time entries of a window: the read behind the Zeiterfassung's week and
// Verlauf (getTimeEntries in entry-read-actions.ts) and the phone's own time
// (own-time-read.ts). The caller is established; this read checks only
// whose entries it may see.

type ProvisionalSource = ProvisionalTimeCorrectionProjection['sources'][number];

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
  // Several requests can name one entry. Its mark names one of them, and a question on any waits for the caller.
  const askedSourceIds = new Set(
    sources.filter((source) => source.awaitsCaller).map((source) => source.sourceId),
  );
  return entries.map((entry) => {
    const pending =
      pendingByLegacyId.get(boundaryOf(entry).id) ??
      (entry.canonicalSegmentId ? pendingBySegmentId.get(entry.canonicalSegmentId) : undefined) ??
      (entry.correctionApplicationId ? pendingByApplicationId.get(entry.correctionApplicationId) : undefined);
    return pending
      ? {
          ...entry,
          pendingCorrectionRequestId: pending.requestId,
          pendingCorrectionKind: pending.kind,
          pendingCorrectionAwaitsCaller: [
            boundaryOf(entry).id,
            entry.canonicalSegmentId,
            entry.correctionApplicationId,
          ].some((id) => id && askedSourceIds.has(id)),
        }
      : entry;
  });
}

/**
 * The window's entries the caller may see: legacy rows and canonical entries,
 * with approved corrections applied, filtered to the window, subject and
 * status, marked with their pending corrections and sorted by time.
 */
function visibleWindowEntries(
  context: ActionContext,
  input: {
    legacyRows: TimeEntryRow[];
    canonicalEntries: TimeEntry[];
    applications: readonly TimeCorrectionApplicationProjection[];
    pendingSources: readonly ProvisionalSource[];
    fromTimestamp: number;
    toTimestamp: number;
    userId: string | undefined;
    status: TimeEntryStatus | undefined;
  },
): TimeEntry[] {
  const { role: callerRole, userId: callerId } = context;
  const { fromTimestamp, toTimestamp, userId, status } = input;
  const visibleEntries = input.legacyRows.filter((entry) =>
    canViewEntries(callerRole, entry.user_id, callerId),
  );
  const visibleCanonicalEntries = input.canonicalEntries.filter((entry) =>
    canViewEntries(callerRole, entry.userId, callerId),
  );
  const projectedEntries = correctedEntriesInWindow(
    [...toTimeEntries(visibleEntries), ...visibleCanonicalEntries],
    input.applications,
    context.orgId,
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

/**
 * The entries of the caller's organization in a window, of one person when
 * `userId` names them: an employee reads only their own. The window is two
 * valid instants in order; the caller's membership is established.
 */
export async function readTimeEntriesWindow(
  context: ActionContext,
  window: {
    fromTimestamp: number;
    toTimestamp: number;
    userId?: string | undefined;
    status?: TimeEntryStatus | undefined;
  },
): Promise<GetTimeEntriesResult> {
  const { fromTimestamp, toTimestamp, userId, status } = window;
  const organizationId = context.orgId;
  const normalizedFrom = new Date(fromTimestamp).toISOString();
  const normalizedTo = new Date(toTimestamp).toISOString();
  // The read reaches the events that close the window's last day at the next midnight.
  const readTo = new Date(windowReadEnd(toTimestamp)).toISOString();

  const admin = createSupabaseAdminClient();

  if (userId && !canViewEntries(context.role, userId, context.userId)) {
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

  const effectiveUserId = context.role === 'employee' ? context.userId : userId;
  if (effectiveUserId) query = query.eq('user_id', effectiveUserId);

  if (status) {
    query = query.eq('status', status);
  }

  // Every read below depends only on the authorized scope and date window.
  // Start legacy rows alongside projections, not one database roundtrip earlier.
  const [legacyResult, [canonicalResult, applications, provisionalProjection]] = await Promise.all([
    readCompleteRows((from, to) => query.range(from, to), LIST_ROW_CAP),
    readWindowProjections(admin, context, {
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
    entries: visibleWindowEntries(context, {
      legacyRows: legacyResult.data ?? [],
      canonicalEntries: canonicalResult.entries,
      applications,
      pendingSources: provisionalProjection.sources,
      fromTimestamp,
      toTimestamp,
      userId,
      status,
    }),
    provisionalEntries: provisionalProjection.entries,
  };
}
