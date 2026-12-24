import { StatusPill } from '@/components/ui/badge';
import type { PurchaseOrderTargetLabel } from '@/lib/inventory/order-schemas';
import { PURCHASE_ORDER_STATE_LABELS, type PurchaseOrderState } from '@/lib/inventory/order-states';
import { orderTargetKindWord } from '@/lib/inventory/order-target';
import { WholeNumbers } from './inventory-parts';

export function PurchaseOrderStateBadge({ state }: { state: PurchaseOrderState }) {
  return (
    <StatusPill domain="purchaseOrder" state={state}>
      {PURCHASE_ORDER_STATE_LABELS[state]}
    </StatusPill>
  );
}

/** „Auftrag AUF-2026-12 · Bad Erdgeschoss“: what an order or a basket is for. */
export function PurchaseOrderTarget({
  target,
}: {
  target: Pick<PurchaseOrderTargetLabel, 'kind' | 'label'>;
}): React.JSX.Element {
  const kind = orderTargetKindWord(target);
  return (
    <>
      {kind && <span className="text-muted-foreground">{kind} </span>}
      <WholeNumbers text={target.label} />
    </>
  );
}

/** „1 Position“, „12 Positionen“. */
export const positionCount = (count: number): string => `${count} ${count === 1 ? 'Position' : 'Positionen'}`;

/** „Großhandel Nordrohr · 4711-AB“, or the supplier alone without an order number. */
export function orderTitle(order: { supplierName: string; supplierOrderNumber: string | null }): string {
  return order.supplierOrderNumber
    ? `${order.supplierName} · ${order.supplierOrderNumber}`
    : order.supplierName;
}
