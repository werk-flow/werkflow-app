import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { getBusinessTodayIso } from '@/lib/date-time/berlin';
import { logError } from '@/lib/logging';
import { formatProfileName } from '@/lib/members/profile-name';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { readInBatches } from '@/lib/supabase/query-batches';
import { standbyCountsOn, toStandbyRuleVersions } from './standby-rule';

/** One switch of the standby rule as the settings show it: who, when, before and after. */
export type StandbyRuleHistoryLine = {
  id: string;
  effectiveFrom: string;
  countsAsWorkingTime: boolean;
  /** Null on the row carried over from before the rule existed. */
  previousCountsAsWorkingTime: boolean | null;
  carriedOver: boolean;
  /** Null when the Admin's account is gone, or on a carried-over row. */
  recordedByName: string | null;
  recordedAt: string;
};

export type StandbyRuleSettings = {
  /** Newest start first. */
  lines: StandbyRuleHistoryLine[];
  /** What a save compares under its lock: a concurrent switch refuses it. */
  ruleCount: number;
  countsToday: boolean;
  today: string;
};

/** The organization's standby rule with every switch, for the Zeiterfassung settings (Admin and Büro). */
export async function readStandbyRuleSettings(
  organizationId: string,
): Promise<ActionResult<{ settings: StandbyRuleSettings }, 'load_failed'>> {
  const admin = createSupabaseAdminClient();
  const { data: rows, error } = await admin
    .from('standby_working_time_rules')
    .select(
      'id, effective_from, counts_as_working_time, previous_counts_as_working_time, carried_over, recorded_by, recorded_at',
    )
    .eq('organization_id', organizationId)
    .order('effective_from', { ascending: false })
    .order('recorded_at', { ascending: false });
  if (error) {
    logError('readStandbyRuleSettings: standby_working_time_rules read failed', error);
    return { success: false, error: 'load_failed' };
  }
  const recorderIds = [...new Set(rows.flatMap((row) => (row.recorded_by ? [row.recorded_by] : [])))];
  const { data: profiles, error: profilesError } = await readInBatches(recorderIds, (batch) =>
    admin
      .from('profiles')
      .select('id, first_name, last_name, email')
      .in('id', [...batch]),
  );
  if (profilesError) {
    logError('readStandbyRuleSettings: profiles read failed', profilesError);
    return { success: false, error: 'load_failed' };
  }
  const nameById = new Map(profiles.map((profile) => [profile.id, formatProfileName(profile)]));
  const today = getBusinessTodayIso();
  return {
    success: true,
    settings: {
      lines: rows.map((row) => ({
        id: row.id,
        effectiveFrom: row.effective_from,
        countsAsWorkingTime: row.counts_as_working_time,
        previousCountsAsWorkingTime: row.previous_counts_as_working_time,
        carriedOver: row.carried_over,
        recordedByName: row.recorded_by ? (nameById.get(row.recorded_by) ?? null) : null,
        recordedAt: row.recorded_at,
      })),
      ruleCount: rows.length,
      countsToday: standbyCountsOn(toStandbyRuleVersions(rows), today),
      today,
    },
  };
}
