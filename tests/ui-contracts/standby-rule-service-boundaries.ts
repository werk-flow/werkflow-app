// Isolated stand-in for `@/lib/time-tracking/standby-rule-actions`: a save
// waits in the write gate until the spec accepts it or refuses it with a code.
import type { SaveStandbyRuleResult } from '@/lib/time-tracking/standby-rule-actions';
import { holdWrite } from './held-write-boundary';

const REFUSALS = [
  'forbidden',
  'organization_changed',
  'period_closed',
  'no_changes',
  'settings_changed',
  'history_full',
  'update_failed',
] as const;
type Refusal = (typeof REFUSALS)[number];
const isRefusal = (code: string): code is Refusal => REFUSALS.some((refusal) => refusal === code);

export async function saveStandbyRule(input: unknown): Promise<SaveStandbyRuleResult> {
  const refusal = await holdWrite('save-standby-rule', input);
  if (refusal === null) return { success: true };
  if (isRefusal(refusal)) return { success: false, error: refusal };
  throw new Error(`Unknown refusal ${refusal}`);
}
