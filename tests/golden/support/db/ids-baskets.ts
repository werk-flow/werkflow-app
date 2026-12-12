import { createAdminClient, persisted, type Persisted } from './shared';

/** The oldest received, not yet taken-over IDS basket of one Auftrag or Lager, or null. */
export async function getWaitingIdsBasket(
  orgId: string,
  target: { kind: 'job' | 'location'; id: string },
): Promise<Persisted<{ id: string }> | null> {
  const { data, error } = await createAdminClient()
    .from('inventory_ids_baskets')
    .select('id')
    .eq('organization_id', orgId)
    .eq('state', 'empfangen')
    .eq(target.kind === 'job' ? 'job_id' : 'location_id', target.id)
    .order('received_at')
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Waiting IDS basket lookup failed: ${error.message}`);
  return data ? persisted({ id: data.id }) : null;
}
