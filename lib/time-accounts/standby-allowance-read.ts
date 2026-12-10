import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import { formatProfileName } from '@/lib/members/profile-name';
import { readProfileReferences } from '@/lib/profile-reference';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  standbyAllowanceOn,
  toStandbyAllowanceRules,
  toStandbyAllowanceUnit,
  type StandbyAllowanceUnit,
} from './standby-allowance';

/** A Pauschale in force: amount in cents and unit. */
type StandbyAllowanceValue = { amountCents: number; unit: StandbyAllowanceUnit };

/** One change of the Pauschale as the settings show it: who, when, before and after. */
export type StandbyAllowanceHistoryLine = {
  id: string;
  effectiveFrom: string;
  /** Null switches it off. */
  value: StandbyAllowanceValue | null;
  previousValue: StandbyAllowanceValue | null;
  /** Null when the Admin's account is gone. */
  recordedByName: string | null;
  recordedAt: string;
};

export type StandbyAllowanceSettings = {
  /** Newest start first. */
  lines: StandbyAllowanceHistoryLine[];
  /** What a save compares under its lock: a concurrent change refuses it. */
  ruleCount: number;
  /** Null while the Pauschale is off today. */
  today: StandbyAllowanceValue | null;
  todayDate: string;
};

function toValue(amountCents: number | null, unit: string | null): StandbyAllowanceValue | null {
  const knownUnit = toStandbyAllowanceUnit(unit);
  return amountCents !== null && knownUnit ? { amountCents, unit: knownUnit } : null;
}

/** The organization's Bereitschaftspauschale with every change, for the Zeiterfassung settings (Admin and Büro). */
export async function readStandbyAllowanceSettings(
  organizationId: string,
): Promise<ActionResult<{ settings: StandbyAllowanceSettings }, 'load_failed'>> {
  const admin = createSupabaseAdminClient();
  const { data: rows, error } = await admin
    .from('standby_allowance_rules')
    .select(
      'id, effective_from, amount_cents, unit, previous_amount_cents, previous_unit, recorded_by, recorded_at',
    )
    .eq('organization_id', organizationId)
    .order('effective_from', { ascending: false })
    .order('recorded_at', { ascending: false })
    .order('id', { ascending: false });
  if (error) {
    logError('readStandbyAllowanceSettings: standby_allowance_rules read failed', error);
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
    logError('readStandbyAllowanceSettings: profile references read failed', referencesError);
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
  const todayDate = getBusinessTodayIso();
  // In the export's order (start, recording, id ascending), so an exact tie resolves alike.
  const ruleToday = standbyAllowanceOn(toStandbyAllowanceRules(rows.toReversed()), todayDate);
  return {
    success: true,
    settings: {
      lines: rows.map((row) => ({
        id: row.id,
        effectiveFrom: row.effective_from,
        value: toValue(row.amount_cents, row.unit),
        previousValue: toValue(row.previous_amount_cents, row.previous_unit),
        recordedByName: row.recorded_by ? (nameById.get(row.recorded_by) ?? null) : null,
        recordedAt: row.recorded_at,
      })),
      ruleCount: rows.length,
      today: ruleToday ? toValue(ruleToday.amountCents, ruleToday.unit) : null,
      todayDate,
    },
  };
}
