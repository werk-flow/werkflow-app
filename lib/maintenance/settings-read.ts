import 'server-only';

import { logError } from '@/lib/logging';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { ActionContext } from '@/lib/org/action-context';
import { maintenanceLookaheadDaysSchema } from './settings';

/** The admin settings page's authorized, uncached read. A missing row keeps the default. */
export async function readMaintenanceLookahead(context: ActionContext): Promise<number> {
  if (context.role !== 'admin') throw new Error('not_authorized');
  const { data, error } = await createSupabaseAdminClient()
    .from('organization_settings')
    .select('maintenance_lookahead_days')
    .eq('organization_id', context.orgId)
    .maybeSingle();
  if (error) {
    logError('readMaintenanceLookahead: settings read failed', error);
    throw new Error('load_failed');
  }
  return maintenanceLookaheadDaysSchema.parse(data?.maintenance_lookahead_days ?? 14);
}
