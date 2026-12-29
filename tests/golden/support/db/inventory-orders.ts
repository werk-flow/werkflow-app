import { createAdminClient, persisted, type Persisted } from './shared';

/** The organization's wholesaler order with this supplier order number, or null before it is recorded. */
export async function getPurchaseOrderByNumber(
  orgId: string,
  supplierOrderNumber: string,
): Promise<Persisted<{ id: string }> | null> {
  const { data, error } = await createAdminClient()
    .from('inventory_purchase_orders')
    .select('id')
    .eq('organization_id', orgId)
    .eq('supplier_order_number', supplierOrderNumber)
    .maybeSingle();
  if (error) throw new Error(`Purchase order ${supplierOrderNumber} lookup failed: ${error.message}`);
  return data ? persisted({ id: data.id }) : null;
}

export async function auditSupplierId(organizationId: string, name: string): Promise<string> {
  const admin = createAdminClient();
  const { data: existing, error: readError } = await admin
    .from('inventory_suppliers')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('name', name)
    .maybeSingle();
  if (readError) throw new Error(`Failed to read the audit supplier: ${readError.message}`);
  if (existing) return existing.id;
  const { data, error } = await admin
    .from('inventory_suppliers')
    .insert({ organization_id: organizationId, name })
    .select('id')
    .single();
  if (error) throw new Error(`Failed to seed the audit supplier: ${error.message}`);
  return data.id;
}
