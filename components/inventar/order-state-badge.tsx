import { Badge } from '@/components/ui/badge';
import { PURCHASE_ORDER_STATE_LABELS, type PurchaseOrderState } from '@/lib/inventory/order-schemas';

// An order's state: delivered is reached and good, a basket waits for the
// office to order it, the rest are neutral.
const STATE_VARIANT: Record<PurchaseOrderState, 'secondary' | 'success' | 'warning' | 'outline'> = {
  warenkorb: 'warning',
  bestellt: 'secondary',
  teilweise_geliefert: 'secondary',
  geliefert: 'success',
  storniert: 'outline',
};

export function PurchaseOrderStateBadge({ state }: { state: PurchaseOrderState }) {
  return (
    <Badge variant={STATE_VARIANT[state]} className="shrink-0">
      {PURCHASE_ORDER_STATE_LABELS[state]}
    </Badge>
  );
}

/** „Großhandel Nordrohr · 4711-AB“, or the supplier alone without an order number. */
export function orderTitle(order: { supplierName: string; supplierOrderNumber: string | null }): string {
  return order.supplierOrderNumber
    ? `${order.supplierName} · ${order.supplierOrderNumber}`
    : order.supplierName;
}
