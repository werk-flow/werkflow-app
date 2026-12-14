'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { isValidIsoDate } from '@/lib/calendar/date-range';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { isPeriodClosedError } from '@/lib/time-tracking/closed-periods';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { STANDBY_ALLOWANCE_MAX_CENTS } from './standby-allowance';
import { canAdminister } from '@/lib/org/can-administer';

const saveStandbyAllowanceInputSchema = z.object({
  // The organization the form was rendered for: another tab may have switched the active one since.
  organizationId: uuidSchema,
  // Integer cents, or null to switch the Pauschale off.
  amountCents: z.number().int().min(1).max(STANDBY_ALLOWANCE_MAX_CENTS).nullable(),
  unit: z.enum(['week', 'shift']).nullable(),
  effectiveFrom: z.string().max(10),
  // The number of changes the form showed: a concurrent change refuses the save.
  expectedRuleCount: z.number().int().min(0).max(100_000),
});

type SaveStandbyAllowanceError =
  | 'not_authenticated'
  | 'org_not_found'
  | 'forbidden'
  | 'invalid_input'
  | 'invalid_date'
  | 'organization_changed'
  | 'period_closed'
  | 'no_changes'
  | 'settings_changed'
  | 'history_full'
  | 'update_failed';

export type SaveStandbyAllowanceResult = ActionResult<object, SaveStandbyAllowanceError>;

const DATABASE_REFUSALS: ReadonlyMap<string, SaveStandbyAllowanceError> = new Map([
  ['not_authorized', 'forbidden'],
  ['settings_changed', 'settings_changed'],
  ['standby_allowance_unchanged', 'no_changes'],
  // The history holds at most 500 entries; it is append-only, so no retry helps.
  ['standby_allowance_history_full', 'history_full'],
  ['invalid_input', 'invalid_input'],
]);

/**
 * An Admin sets the Bereitschaftspauschale, or switches it off, from a start
 * date (docs/features/time-tracking.md, „Bereitschaftspauschale“). The
 * database checks the Admin again, refuses a start in or before a closed
 * period and records the change with the amount and unit before it.
 */
export async function saveStandbyAllowance(input: unknown): Promise<SaveStandbyAllowanceResult> {
  const parsed = saveStandbyAllowanceInputSchema.safeParse(input);
  const auth = await resolveActionContext();
  if (!auth.success) {
    return { success: false, error: auth.error === 'not_authenticated' ? auth.error : 'org_not_found' };
  }
  const { userId, orgId, role } = auth.context;
  if (!canAdminister(role)) return { success: false, error: 'forbidden' };
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { organizationId, amountCents, unit, effectiveFrom, expectedRuleCount } = parsed.data;
  if ((amountCents === null) !== (unit === null)) return { success: false, error: 'invalid_input' };
  if (organizationId !== orgId) return { success: false, error: 'organization_changed' };
  if (!isValidIsoDate(effectiveFrom)) return { success: false, error: 'invalid_date' };

  const { error } = await createSupabaseAdminClient().rpc(
    'save_standby_allowance_rule',
    rpcArgs('save_standby_allowance_rule', {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_amount_cents: amountCents,
      p_unit: unit,
      p_effective_from: effectiveFrom,
      p_expected_rule_count: expectedRuleCount,
    }),
  );
  if (error) {
    if (isPeriodClosedError(error)) return { success: false, error: 'period_closed' };
    const refusal = DATABASE_REFUSALS.get(error.message);
    if (refusal) return { success: false, error: refusal };
    logError('saveStandbyAllowance: save_standby_allowance_rule failed', error);
    return { success: false, error: 'update_failed' };
  }

  // The action's response renders the settings with the new change in the history.
  revalidatePath('/einstellungen/zeiterfassung');
  return { success: true };
}
