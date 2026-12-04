import { randomUUID } from 'node:crypto';
import { getInventoryUnitLabel } from '../../../lib/inventory/types';
import { rpcArgs } from '../../../lib/supabase/rpc-args';
import { createAdminClient, persisted, type Persisted } from '../../golden/support/db/shared';
import type { TestWorld } from '../../golden/support/world';

/**
 * One order of the audit world for its Lager, recorded once per world through
 * the database function the office's dialog calls: a synthetic wholesaler and
 * the world's article in its own unit.
 */
export async function ensureAuditOrder(world: TestWorld): Promise<Persisted<{ id: string }>> {
  const existing = await readAuditOrder(world);
  if (existing) return existing;
  await recordAuditOrder(world);
  const recorded = await readAuditOrder(world);
  if (!recorded) throw new Error('The recorded audit order could not be read back.');
  return recorded;
}

// Constant texts: the visual references compare them across runs, and each world is its own organization.
const AUDIT_ORDER_NUMBER = 'NR-4711';

/** The world's audit order, found by its number, so every audit of one world opens the same order. */
async function readAuditOrder(world: TestWorld): Promise<Persisted<{ id: string }> | null> {
  const { data, error } = await createAdminClient()
    .from('inventory_purchase_orders')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('supplier_order_number', AUDIT_ORDER_NUMBER)
    .maybeSingle();
  if (error) throw new Error(`Failed to read the audit order: ${error.message}`);
  return data ? persisted({ id: data.id }) : null;
}

async function recordAuditOrder(world: TestWorld): Promise<void> {
  const admin = createAdminClient();
  // A world may already hold this wholesaler, whose name is unique in it.
  const supplierId = await auditSupplierId(world);
  const { data: item, error: itemError } = await admin
    .from('inventory_items')
    .select('unit')
    .eq('organization_id', world.orgId)
    .eq('id', world.inventory.itemId)
    .single();
  if (itemError) throw new Error(`Failed to read the order's article: ${itemError.message}`);
  const { data: orderId, error } = await admin.rpc(
    'create_purchase_order',
    rpcArgs('create_purchase_order', {
      p_organization_id: world.orgId,
      p_actor_id: world.users.admin.id,
      p_operation_id: randomUUID(),
      p_supplier_id: supplierId,
      p_job_id: null,
      p_project_id: null,
      p_location_id: world.inventory.locationId,
      p_state: 'bestellt',
      p_supplier_order_number: AUDIT_ORDER_NUMBER,
      p_kommission: 'Lager auffüllen',
      p_lines: [
        {
          itemId: world.inventory.itemId,
          supplierArticleNumber: 'NR-CU15',
          quantity: 25,
          unit: item.unit,
          unitText: getInventoryUnitLabel(item.unit),
          priceCents: 1290,
          priceQuantity: 10,
        },
      ],
    }),
  );
  if (error || !orderId) throw new Error(`Failed to record the audit order: ${error?.message ?? 'no id'}`);
}

async function auditSupplierId(world: TestWorld): Promise<string> {
  const admin = createAdminClient();
  const name = 'Großhandel Nordrohr';
  const { data: existing, error: readError } = await admin
    .from('inventory_suppliers')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('name', name)
    .maybeSingle();
  if (readError) throw new Error(`Failed to read the order's supplier: ${readError.message}`);
  if (existing) return existing.id;
  const { data, error } = await admin
    .from('inventory_suppliers')
    .insert({ organization_id: world.orgId, name })
    .select('id')
    .single();
  if (error) throw new Error(`Failed to seed the order's supplier: ${error.message}`);
  return data.id;
}
