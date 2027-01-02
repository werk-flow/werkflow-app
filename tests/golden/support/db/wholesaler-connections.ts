import { randomUUID } from 'node:crypto';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { createAdminClient } from './shared';

/** The made-up wholesaler the seed connects (lib/wholesaler-access/known-wholesalers.ts). */
export const SEEDED_WHOLESALER = { key: 'nordrohr', name: 'Großhandel Nordrohr' } as const;

/**
 * Stores a login for the made-up Nordrohr in the organization, as its Admin,
 * through the one save function. The ciphertext is a placeholder: the
 * settings page shows only who stored it and when, and never opens it.
 */
export async function seedWholesalerConnection({
  organizationId,
  adminId,
}: {
  organizationId: string;
  adminId: string;
}): Promise<void> {
  const admin = createAdminClient();
  const stored = await admin
    .from('inventory_supplier_connections')
    .select('id, supplier_id, updated_at')
    .eq('organization_id', organizationId)
    .eq('wholesaler_key', SEEDED_WHOLESALER.key)
    .maybeSingle();
  if (stored.error) throw new Error(`wholesaler connection read failed: ${stored.error.message}`);
  const supplier = await admin
    .from('inventory_suppliers')
    .select('id')
    .eq('organization_id', organizationId)
    .ilike('name', SEEDED_WHOLESALER.name)
    .maybeSingle();
  if (supplier.error) throw new Error(`wholesaler supplier read failed: ${supplier.error.message}`);
  const supplierId = stored.data?.supplier_id ?? supplier.data?.id ?? randomUUID();
  const { error } = await admin.rpc(
    'save_inventory_supplier_connection',
    rpcArgs('save_inventory_supplier_connection', {
      p_organization_id: organizationId,
      p_actor_id: adminId,
      p_wholesaler_key: SEEDED_WHOLESALER.key,
      p_supplier_id: supplierId,
      p_supplier_name: stored.data || supplier.data ? null : SEEDED_WHOLESALER.name,
      p_user_name: 'sonnenberg',
      p_customer_number: '40711',
      p_password_ciphertext: 'cGxhY2Vob2xkZXI=',
      p_password_key_version: 1,
      p_client_secret: 'keep',
      p_client_secret_ciphertext: null,
      p_client_secret_key_version: null,
      p_expected_connection_id: stored.data?.id ?? null,
      p_expected_revision: stored.data?.updated_at ?? null,
    }),
  );
  if (error) throw new Error(`wholesaler connection seed failed: ${error.message}`);
}
