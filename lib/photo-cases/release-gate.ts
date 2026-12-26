import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/**
 * Whether WerkFlow released the automations to this organization: it has a row in `automation_releases`. Without
 * it no page and no action answers. A failed read throws; it never counts as released or as not released.
 */
export async function isAutomationReleasedFor(organizationId: string): Promise<boolean> {
  const { data, error } = await createSupabaseAdminClient()
    .from('automation_releases')
    .select('organization_id')
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error('automation_release_read_failed');
  return data !== null;
}
