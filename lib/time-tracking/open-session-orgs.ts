import 'server-only';

import { logError } from '@/lib/logging';
import type { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { getLocalDayEnd, getLocalDayStart } from '@werkflow/domain/berlin';
import { TIME_ENTRY_TYPES } from '@werkflow/domain/time-entries';
import { constrainedValue } from '@/lib/validation/constrained-value';
import { closesDayBefore } from './work-sessions';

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
  const start = getLocalDayStart(referenceDate);
  const end = getLocalDayEnd(referenceDate);
  const effectiveEnd = new Date(Math.min(end.getTime(), Date.now())).toISOString();

  const { data: rows, error } = await readCompleteRows(
    (from, to) =>
      // tenant-scope: cross-organization-by-design — one person works in one organization at a time, so the open-session guard reads that person's entries in every organization and returns only organization names.
      admin
        .from('time_entries')
        .select('organization_id, entry_type, timestamp, status')
        .eq('user_id', userId)
        .gte('timestamp', start.toISOString())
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

  const seenOrgs = new Set<string>();
  const openOrgIds = new Set<string>();

  for (const row of rows || []) {
    const orgId = row.organization_id;
    if (!orgId || seenOrgs.has(orgId)) continue;
    const entryType = constrainedValue(TIME_ENTRY_TYPES, row.entry_type, 'time_entries.entry_type');
    if (closesDayBefore({ entryType, timestamp: row.timestamp })) continue;
    seenOrgs.add(orgId);

    if (entryType !== 'clock_out') {
      openOrgIds.add(orgId);
    }
  }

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
