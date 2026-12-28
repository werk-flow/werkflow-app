// Isolated stand-ins for the writes of Einstellungen → Zeiterfassung: each waits in the write gate until the
// spec accepts it or refuses it with a code. The standby rule has its own (standby-rule-service-boundaries.ts).
import type { CalendarActionResult } from '@/lib/org/calendar-actions';
import type { SaveStandbyAllowanceResult } from '@/lib/time-accounts/standby-allowance-actions';
import { breakPolicyValuesOf, type TimeTrackingSettingsValues } from '@/lib/time-tracking/break-rule-form';
import type { UpdateTimeTrackingSettingsResult } from '@/lib/time-tracking/settings-actions';
import { holdWrite } from './held-write-boundary';

const RULE_REFUSALS = ['not_authorized', 'invalid_input', 'no_changes', 'update_failed'] as const;
const ALLOWANCE_REFUSALS = ['period_closed', 'no_changes', 'settings_changed', 'update_failed'] as const;

function refusalOf<Code extends string>(known: readonly Code[], refusal: string): Code {
  const code = known.find((candidate) => candidate === refusal);
  if (!code) throw new Error(`Unknown refusal ${refusal}`);
  return code;
}

export async function updateTimeTrackingSettings(
  input: TimeTrackingSettingsValues,
): Promise<UpdateTimeTrackingSettingsResult> {
  const refusal = await holdWrite('updateTimeTrackingSettings', input);
  return refusal
    ? { success: false, error: refusalOf(RULE_REFUSALS, refusal) }
    : { success: true, policy: breakPolicyValuesOf(input) };
}

export async function saveStandbyAllowance(input: unknown): Promise<SaveStandbyAllowanceResult> {
  const refusal = await holdWrite('saveStandbyAllowance', input);
  return refusal ? { success: false, error: refusalOf(ALLOWANCE_REFUSALS, refusal) } : { success: true };
}

async function heldCalendarWrite(kind: string, input: unknown): Promise<CalendarActionResult> {
  const refusal = await holdWrite(kind, input);
  return refusal ? { success: false, error: refusal } : { success: true };
}

export const setHolidayRegion = (region: string | null) => heldCalendarWrite('setHolidayRegion', { region });
export const addClosureDay = (input: { closureDate: string; label?: string }) =>
  heldCalendarWrite('addClosureDay', input);
export const removeClosureDay = (closureDayId: string) =>
  heldCalendarWrite('removeClosureDay', { closureDayId });
