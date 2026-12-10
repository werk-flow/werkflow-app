import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import { formatProfileName } from '@/lib/members/profile-name';
import { readProfileReferences } from '@/lib/profile-reference';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { standbyCountsOn, toStandbyRuleVersions, zeitkontoFollowsStandbyRule } from './standby-rule';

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
  /** False for an organization from before the rule until its first switch: its credit rules still decide. */
  zeitkontoFollowsRule: boolean;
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
    .order('recorded_at', { ascending: false })
    .order('id', { ascending: false });
  if (error) {
    logError('readStandbyRuleSettings: standby_working_time_rules read failed', error);
    return { success: false, error: 'load_failed' };
  }
  const recorderIds = [...new Set(rows.flatMap((row) => (row.recorded_by ? [row.recorded_by] : [])))];
  // A former Admin stays named, without their current email.
  const { data: references, error: referencesError } = await readProfileReferences(
    admin,
    organizationId,
    recorderIds,
  );
  if (referencesError) {
    logError('readStandbyRuleSettings: profile references read failed', referencesError);
    return { success: false, error: 'load_failed' };
  }
  const nameById = new Map(
    [...references].map(([userId, reference]) => [
      userId,
      formatProfileName({
        first_name: reference.firstName,
        last_name: reference.lastName,
        email: reference.email,
      }),
    ]),
  );
  const today = getBusinessTodayIso();
  // Read in the other readers' order (start, recording, id ascending), so an exact tie
  // resolves to the same switch as in the day views, the Zeitkonto and the database.
  const versions = toStandbyRuleVersions(rows.toReversed());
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
      countsToday: standbyCountsOn(versions, today),
      zeitkontoFollowsRule: zeitkontoFollowsStandbyRule(versions, today),
      today,
    },
  };
}
