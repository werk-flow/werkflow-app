'use client';

import { Ban } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { useBanner } from '@/components/ui/banner';
import { TextLink } from '@/components/ui/text-link';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import type { RecordAction } from '@/components/shared/record-actions';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { cancelPurchaseOrder } from '@/lib/inventory/order-actions';
import { canCancelPurchaseOrder, type PurchaseOrderDetail } from '@/lib/inventory/order-schemas';
import { PURCHASE_ORDERS_CRUMB } from '@/lib/inventory/orders-crumb';
import { formatBerlinDateTime } from '@/lib/utils';
import { GoodsReceiptHistory } from './goods-receipt-history';
import { PurchaseOrderLines } from './order-lines';
import { orderTitle, PurchaseOrderStateBadge } from './order-state-badge';
import { useGoodsReceipt } from './use-goods-receipt';

const CANCEL_MESSAGES = {
  order_not_found: 'Diese Bestellung gibt es nicht mehr.',
  order_not_cancellable:
    'Für diese Bestellung ist schon Ware eingegangen. Sie lässt sich nicht mehr stornieren.',
  work_changed:
    'Der Auftrag wurde inzwischen in ein anderes Projekt verschoben. Lade die Seite neu und versuche es noch einmal.',
  material_use_recorded:
    'Auf dem Auftrag wurde schon Material dieser Bestellung als verbraucht erfasst. Die Bestellung lässt sich deshalb nicht stornieren.',
};

const TARGET_LABEL: Record<PurchaseOrderDetail['target']['kind'], string> = {
  job: 'Auftrag',
  project: 'Projekt',
  location: 'Lager',
};

function section(id: string, title: string, content: ReactNode) {
  return { id, title, state: { kind: 'ready', content } } as const;
}

/** „2 von 3 Positionen sind noch offen.“: a line without a matching article stays open as well. */
function openLinesLabel(lines: PurchaseOrderDetail['lines']): string {
  const open = lines.filter(
    (line) => line.baseQuantity === null || line.receivedBaseQuantity < line.baseQuantity,
  ).length;
  if (lines.length === 1) return 'Die Position ist noch offen.';
  return `${open} von ${lines.length} Positionen ${open === 1 ? 'ist' : 'sind'} noch offen.`;
}

/** What the order waits for, or why nothing can arrive on it yet. */
function stepWords(order: PurchaseOrderDetail, receivable: boolean): { title: string; detail: string } {
  if (receivable) return { title: 'Nächster Schritt: Ware annehmen', detail: openLinesLabel(order.lines) };
  return order.state === 'warenkorb'
    ? {
        title: 'Noch nicht bestellt',
        detail: 'Der Großhändler hat diesen Warenkorb nicht als Bestellung gemeldet.',
      }
    : {
        title: 'Noch kein Wareneingang möglich',
        detail: 'Keine Position passt zu einem Artikel im Inventar. Der Grund steht bei jeder Position.',
      };
}

/** The receipt and „Stornieren“ while nothing has arrived. A delivered or cancelled order has no next step. */
function useOrderStep(order: PurchaseOrderDetail) {
  const receipt = useGoodsReceipt(order);
  const [cancelling, setCancelling] = useState(false);
  const cancellable = canCancelPurchaseOrder(order.state);
  if (!receipt && !cancellable) return null;
  const cancel: RecordAction = {
    id: 'stornieren',
    label: 'Stornieren',
    icon: Ban,
    onClick: () => setCancelling(true),
  };
  return {
    next: {
      ...stepWords(order, receipt !== null),
      ...(receipt && { action: receipt.action }),
      ...(cancellable && !order.hasRecordedUse && { secondary: [cancel] }),
      ...(cancellable &&
        order.hasRecordedUse && {
          feedback: (
            <p className="text-sm text-muted-foreground">
              Auf dem Auftrag wurde schon Material dieser Bestellung als verbraucht erfasst. Deshalb lässt sie
              sich nicht mehr stornieren.
            </p>
          ),
        }),
    },
    dialogs: (
      <>
        {receipt?.dialog}
        {cancellable && !order.hasRecordedUse && (
          <CancelOrder order={order} open={cancelling} onOpenChange={setCancelling} />
        )}
      </>
    ),
  };
}

/** Who it was ordered from, under which number and what for. */
function orderFacts(order: PurchaseOrderDetail) {
  return [
    section('grosshaendler', 'Großhändler', <p className="font-semibold">{order.supplierName}</p>),
    section('bestellnummer', 'Bestellnummer', order.supplierOrderNumber ?? '—'),
    section(
      'ziel',
      TARGET_LABEL[order.target.kind],
      <TextLink href={order.target.href}>{order.target.label}</TextLink>,
    ),
  ];
}

/** The order's note for the wholesaler, and who recorded or cancelled it when. */
function orderDetails(order: PurchaseOrderDetail) {
  return section(
    'angaben',
    'Angaben zur Bestellung',
    <MetadataFacts
      fields={[
        { label: 'Kommission', value: order.kommission ?? '—' },
        { label: 'Angelegt', value: `${formatBerlinDateTime(order.createdAt)} von ${order.createdByName}` },
        ...(order.cancelledAt
          ? [
              {
                label: 'Storniert',
                value: `${formatBerlinDateTime(order.cancelledAt)} von ${order.cancelledByName}`,
              },
            ]
          : []),
      ]}
    />,
  );
}

/** What arrived; nothing while no receipt is booked, because each line says what is still open. */
function receiptSection({ receipts, target }: PurchaseOrderDetail) {
  if (receipts?.length === 0) return null;
  const title = 'Wareneingänge';
  return receipts
    ? {
        ...section(
          'wareneingaenge',
          title,
          <GoodsReceiptHistory receipts={receipts} workLabel={target.label} />,
        ),
        count: receipts.length,
      }
    : ({
        id: 'wareneingaenge',
        title,
        state: {
          kind: 'failed',
          message: 'Die Wareneingänge konnten nicht geladen werden',
          detail: 'Die Bestellung und ihre Positionen sind aktuell.',
        },
      } as const);
}

/** An order as a record: its receipt first, its lines, its facts beside them and what arrived last. */
export function PurchaseOrderDetailView({ order }: { order: PurchaseOrderDetail }) {
  // The order through the inventory signal, the job's or project's name through its own table, and a
  // recorded use on a planned line, which withdraws „Stornieren“.
  useRealtimeRouterRefresh({ tables: ['inventory_page_signals', 'jobs', 'projects', 'job_material_lines'] });
  const step = useOrderStep(order);
  const receipts = receiptSection(order);
  return (
    <>
      <RecordPageFrame
        variant="standard"
        back={PURCHASE_ORDERS_CRUMB}
        number={order.supplierOrderNumber ? `Bestellung ${order.supplierOrderNumber}` : 'Bestellung'}
        state={{
          kind: 'ready',
          title: `Bestellung bei ${order.supplierName}`,
          badges: <PurchaseOrderStateBadge state={order.state} />,
          customer: <TextLink href={order.target.href}>{order.target.label}</TextLink>,
          ...(step && { next: step.next }),
          main: [
            {
              ...section('positionen', 'Positionen', <PurchaseOrderLines lines={order.lines} />),
              count: order.lines.length,
            },
          ],
          facts: orderFacts(order),
          side: { afterFacts: [orderDetails(order)] },
          ...(receipts && { history: [receipts] }),
        }}
      />
      {step?.dialogs}
    </>
  );
}

function CancelOrder({
  order,
  open,
  onOpenChange,
}: {
  order: PurchaseOrderDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { showBanner } = useBanner();
  const cancel = useServerAction(cancelPurchaseOrder);
  const plansOnWork = order.target.kind !== 'location';
  return (
    <ConfirmActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Bestellung „${orderTitle(order)}“ stornieren?`}
      description={
        plansOnWork
          ? `Die Bestellung wird storniert, und ihr Material verschwindet aus der Planung von ${order.target.label}. Was dort schon entnommen wurde, bleibt gebucht.`
          : 'Die Bestellung wird storniert. Der Bestand ändert sich nicht.'
      }
      confirmLabel="Bestellung stornieren"
      onConfirm={async () => {
        const result = await cancel.run(order.id);
        if (!result.success)
          return describeFailure(result, CANCEL_MESSAGES, 'Die Bestellung konnte nicht storniert werden.');
        showBanner({ variant: 'success', message: 'Die Bestellung wurde storniert.' });
        return null;
      }}
    />
  );
}
