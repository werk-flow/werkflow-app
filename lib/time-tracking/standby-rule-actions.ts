'use server';

import { revalidatePath, updateTag } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { isValidIsoDate } from '@/lib/calendar/date-range';
import { CACHE_TAGS } from '@/lib/data/cached';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { isPeriodClosedError } from './closed-periods';
import { STANDBY_RULE_CARRIED_OVER_FROM } from './standby-rule';
import { canAdminister } from '@/lib/org/can-administer';

const saveStandbyRuleInputSchema = z.object({
  // The organization the form was rendered for: another tab may have switched the active one since.
  organizationId: uuidSchema,
  countsAsWorkingTime: z.boolean(),
  effectiveFrom: z.string().max(10),
  // The number of switches the form showed: a concurrent switch refuses the save.
  expectedRuleCount: z.number().int().min(0).max(100_000),
});

export type SaveStandbyRuleResult = ActionResult<
  object,
  | 'not_authenticated'
  | 'org_not_found'
  | 'forbidden'
  | 'invalid_input'
  | 'invalid_date'
  | 'date_too_early'
  | 'organization_changed'
  | 'period_closed'
  | 'no_changes'
  | 'settings_changed'
  | 'history_full'
  | 'update_failed'
>;

const DATABASE_REFUSALS = {
  not_authorized: 'forbidden',
  settings_changed: 'settings_changed',
  standby_rule_unchanged: 'no_changes',
  // The history holds at most 500 entries; it is append-only, so no retry helps.
  standby_rule_history_full: 'history_full',
  invalid_input: 'invalid_input',
} as const;

function isDatabaseRefusal(message: string): message is keyof typeof DATABASE_REFUSALS {
  return Object.hasOwn(DATABASE_REFUSALS, message);
}

/**
 * An Admin switches whether standby without a call-out counts as working time
 * from a start date (docs/features/time-tracking.md, „Standby rule“). The
 * database checks the Admin again, refuses a start in a closed period and
 * records the switch with the value before it; recorded minutes never change.
 */
export async function saveStandbyRule(input: unknown): Promise<SaveStandbyRuleResult> {
  const parsed = saveStandbyRuleInputSchema.safeParse(input);
  const auth = await resolveActionContext();
  if (!auth.success) {
    return { success: false, error: auth.error === 'not_authenticated' ? auth.error : 'org_not_found' };
  }
  const { userId, orgId, role } = auth.context;
  if (!canAdminister(role)) return { success: false, error: 'forbidden' };
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { organizationId, countsAsWorkingTime, effectiveFrom, expectedRuleCount } = parsed.data;
  if (organizationId !== orgId) return { success: false, error: 'organization_changed' };
  if (!isValidIsoDate(effectiveFrom)) return { success: false, error: 'invalid_date' };
  if (effectiveFrom <= STANDBY_RULE_CARRIED_OVER_FROM) return { success: false, error: 'date_too_early' };

  const { error } = await createSupabaseAdminClient().rpc(
    'save_standby_working_time_rule',
    rpcArgs('save_standby_working_time_rule', {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_counts_as_working_time: countsAsWorkingTime,
      p_effective_from: effectiveFrom,
      p_expected_rule_count: expectedRuleCount,
    }),
  );
  if (error) {
    if (isPeriodClosedError(error)) return { success: false, error: 'period_closed' };
    if (isDatabaseRefusal(error.message)) return { success: false, error: DATABASE_REFUSALS[error.message] };
    logError('saveStandbyRule: save_standby_working_time_rule failed', error);
    return { success: false, error: 'update_failed' };
  }

  // The cached settings carry the rule to every day view; the pages re-render with it.
  updateTag(CACHE_TAGS.organizationSettings(orgId));
  revalidatePath('/einstellungen/zeiterfassung');
  return { success: true };
}
