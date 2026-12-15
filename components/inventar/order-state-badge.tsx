import { StatusPill } from '@/components/ui/badge';
import { PURCHASE_ORDER_STATE_LABELS, type PurchaseOrderState } from '@/lib/inventory/order-schemas';

export function PurchaseOrderStateBadge({ state }: { state: PurchaseOrderState }) {
  return (
    <StatusPill domain="purchaseOrder" state={state}>
      {PURCHASE_ORDER_STATE_LABELS[state]}
    </StatusPill>
  );
}

/** „Großhandel Nordrohr · 4711-AB“, or the supplier alone without an order number. */
export function orderTitle(order: { supplierName: string; supplierOrderNumber: string | null }): string {
  return order.supplierOrderNumber
    ? `${order.supplierName} · ${order.supplierOrderNumber}`
    : order.supplierName;
}
