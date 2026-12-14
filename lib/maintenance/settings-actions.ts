'use server';

import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { maintenanceLookaheadInputSchema } from './settings';
import { canAdminister } from '@/lib/org/can-administer';

export async function updateMaintenanceLookahead(input: {
  organizationId: string;
  days: number;
}): Promise<
  ActionResult<
    { days: number },
    'not_authenticated' | 'not_a_member' | 'not_authorized' | 'invalid_input' | 'update_failed'
  >
> {
  const parsed = maintenanceLookaheadInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContextFor(parsed.data.organizationId);
  if (!auth.success) return auth;
  if (!canAdminister(auth.context.role)) return { success: false, error: 'not_authorized' };
  const { error } = await createSupabaseAdminClient().rpc(
    'update_maintenance_lookahead',
    rpcArgs('update_maintenance_lookahead', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_lookahead_days: parsed.data.days,
    }),
  );
  if (error) {
    logError('updateMaintenanceLookahead: settings write failed', error);
    return { success: false, error: 'update_failed' };
  }
  revalidatePath('/einstellungen/auftraege-projekte');
  revalidatePath('/aufgaben');
  return { success: true, days: parsed.data.days };
}
