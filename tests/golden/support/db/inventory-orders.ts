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
