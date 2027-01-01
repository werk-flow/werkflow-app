import { createAdminClient, persisted, type Persisted } from './shared';

/** The oldest received, not yet taken-over IDS basket of one Lager, or null. */
export async function getWaitingIdsBasket(
  orgId: string,
  locationId: string,
): Promise<Persisted<{ id: string }> | null> {
  const { data, error } = await createAdminClient()
    .from('inventory_ids_baskets')
    .select('id')
    .eq('organization_id', orgId)
    .eq('state', 'empfangen')
    .eq('location_id', locationId)
    .order('received_at')
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Waiting IDS basket lookup failed: ${error.message}`);
  return data ? persisted({ id: data.id }) : null;
}
