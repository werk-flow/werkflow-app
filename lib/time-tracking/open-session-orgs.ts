import 'server-only';

import { logError } from '@/lib/logging';
import type { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { getLocalDayEnd, getLocalDayStart } from '@werkflow/domain/berlin';
import { compareTimeEntries, TIME_ENTRY_TYPES, type TimeEntryType } from '@werkflow/domain/time-entries';
import { constrainedValue } from '@/lib/validation/constrained-value';
import { isInEntryWindow, windowReadEnd } from './work-sessions';

type OpenSessionOrg = { organizationId: string; organizationName: string };

/**
 * A live session stays open across midnight. A start recorded as an entry
 * runs only on its Berlin day. Sign-out ends live sessions separately.
 * Null means the person's clock state is unknown.
 */
export async function getOpenSessionOrgsForUserOnDay(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  userId: string,
  referenceDate: Date,
  scope: 'all' | 'entries-only' = 'all',
): Promise<OpenSessionOrg[] | null> {
  const day = {
    fromMs: getLocalDayStart(referenceDate).getTime(),
    toMs: getLocalDayEnd(referenceDate).getTime(),
  };
  // An end at the next midnight closes this day.
  const effectiveEnd = new Date(Math.min(windowReadEnd(day.toMs), Date.now())).toISOString();

  const { data: rows, error } = await readCompleteRows(
    (from, to) =>
      // tenant-scope: cross-organization-by-design — one person works in one organization at a time, so the open-session guard reads that person's entries in every organization and returns only organization names.
      admin
        .from('time_entries')
        .select('id, organization_id, entry_type, timestamp, status, created_at')
        .eq('user_id', userId)
        .gte('timestamp', new Date(day.fromMs).toISOString())
        .lte('timestamp', effectiveEnd)
        .neq('status', 'rejected')
        .neq('status', 'pending_delete')
        .order('timestamp', { ascending: false })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );

  if (error) {
    logError('Error fetching user entries for open-session check:', error);
    return null;
  }

  // The day's order, not only its instants: a break and the day can end in the same minute.
  const latestByOrg = new Map<
    string,
    { id: string; entryType: TimeEntryType; timestamp: string; createdAt: string }
  >();
  for (const row of rows || []) {
    const entryType = constrainedValue(TIME_ENTRY_TYPES, row.entry_type, 'time_entries.entry_type');
    const entry = { id: row.id, entryType, timestamp: row.timestamp, createdAt: row.created_at };
    if (!isInEntryWindow(entry, day)) continue;
    const latest = latestByOrg.get(row.organization_id);
    if (!latest || compareTimeEntries(entry, latest) > 0) latestByOrg.set(row.organization_id, entry);
  }
  const openOrgIds = new Set(
    [...latestByOrg].flatMap(([orgId, { entryType }]) => (entryType === 'clock_out' ? [] : [orgId])),
  );

  if (scope === 'all') {
    const sessions = await readCompleteRows(
      (from, to) =>
        // tenant-scope: cross-organization-by-design — the same person's live clock blocks a second start in any organization.
        admin
          .from('time_sessions')
          .select('organization_id')
          .eq('user_id', userId)
          .is('ended_at', null)
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    );
    if (sessions.error) {
      logError('Error fetching live sessions for open-session check:', sessions.error);
      return null;
    }
    for (const session of sessions.data) openOrgIds.add(session.organization_id);
  }

  if (openOrgIds.size === 0) return [];

  const { data: orgs, error: orgErr } = await readInBatches([...openOrgIds], (batch) =>
    admin
      .from('organizations')
      .select('id, name')
      .in('id', [...batch]),
  );

  if (orgErr) {
    logError('Error fetching org names for open-session check:', orgErr);
  }

  const nameById = new Map<string, string>();
  for (const o of orgs || []) {
    nameById.set(o.id, o.name);
  }

  return [...openOrgIds].map((id) => ({
    organizationId: id,
    organizationName: nameById.get(id) || 'Unbekannte Organisation',
  }));
}
