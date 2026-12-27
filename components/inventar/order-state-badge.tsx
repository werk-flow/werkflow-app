import { StatusPill } from '@/components/ui/badge';
import {
  PURCHASE_ORDER_STATE_LABELS,
  type PurchaseOrderTargetLabel,
  type PurchaseOrderState,
} from '@/lib/inventory/order-schemas';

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

const TARGET_PREFIX = { job: 'Auftrag', project: 'Projekt', location: 'Lager' } as const;

export function OrderTarget({ target }: { target: PurchaseOrderTargetLabel }) {
  if (target.kind === 'location' && /^Lager\b/i.test(target.label)) return <>{target.label}</>;
  return (
    <>
      <span className="text-muted-foreground">{TARGET_PREFIX[target.kind]}</span> {target.label}
    </>
  );
}

export const positionCount = (count: number) => (count === 1 ? '1 Position' : `${count} Positionen`);
