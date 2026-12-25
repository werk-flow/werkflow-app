import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { readInBatches } from '@/lib/supabase/query-batches';

/**
 * The organizations among `organizationIds` that WerkFlow released the automations to: those with a row
 * in `automation_releases`. A failed read throws; it never counts as released or as not released.
 */
export async function readAutomationReleases(organizationIds: readonly string[]): Promise<string[]> {
  if (organizationIds.length === 0) return [];
  const admin = createSupabaseAdminClient();
  const { data, error } = await readInBatches(organizationIds, (batch) =>
    admin.from('automation_releases').select('organization_id').in('organization_id', batch),
  );
  if (error) throw new Error('automation_release_read_failed');
  return data.map((row) => row.organization_id);
}

/** Whether this organization has the automations: without it no page and no action answers. */
export async function isAutomationReleasedFor(organizationId: string): Promise<boolean> {
  return (await readAutomationReleases([organizationId])).length > 0;
}
