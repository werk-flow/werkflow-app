'use server';

import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { maintenanceLookaheadInputSchema } from './settings';

export async function updateMaintenanceLookahead(input: {
  days: number;
}): Promise<
  ActionResult<
    { days: number },
    'not_authenticated' | 'no_active_org' | 'not_authorized' | 'invalid_input' | 'update_failed'
  >
> {
  const parsed = maintenanceLookaheadInputSchema.safeParse(input);
  const auth = await resolveActionContext();
  if (!auth.success) return auth;
  if (auth.context.role !== 'admin') return { success: false, error: 'not_authorized' };
  if (!parsed.success) return { success: false, error: 'invalid_input' };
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
