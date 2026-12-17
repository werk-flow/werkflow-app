'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { PurchaseOrderDetail, PurchaseOrderLine } from '@/lib/inventory/order-schemas';
import type { GoodsReceiptDialogProps } from './goods-receipt-dialog';

// „Wareneingang buchen“ on the order page. The form and its field stack download on the
// button's intent, so they stay out of the order page's entry chunks and leave the
// bundler's shared chunks of other pages as they were (`audit:lab:office`).
const receiptDialog = lazyDialog<GoodsReceiptDialogProps>(() =>
  import('./goods-receipt-dialog').then((module) => module.GoodsReceiptDialog),
);

/** A line that takes a receipt: it maps, converts and has something open. */
export type ReceivableLine = PurchaseOrderLine & { baseQuantity: number; baseUnit: string; open: number };

function receivableLines(order: PurchaseOrderDetail): ReceivableLine[] {
  return order.lines.flatMap((line) =>
    line.itemId !== null &&
    line.baseQuantity !== null &&
    line.baseUnit !== null &&
    line.receivedBaseQuantity < line.baseQuantity
      ? [
          {
            ...line,
            baseQuantity: line.baseQuantity,
            baseUnit: line.baseUnit,
            open: Math.round((line.baseQuantity - line.receivedBaseQuantity) * 1000) / 1000,
          },
        ]
      : [],
  );
}

/** The opener, shown while some line still has something open. */
export function GoodsReceiptButton({ order }: { order: PurchaseOrderDetail }) {
  const [open, setOpen] = useState(false);
  const waiting = receiptDialog.useWaiting(open);
  const lines = receivableLines(order);
  // Hidden while empty: no line has anything left to receive.
  if (lines.length === 0) return null;
  return (
    <>
      <Button
        pending={waiting}
        onClick={() => {
          receiptDialog.preload();
          setOpen(true);
        }}
        onPointerEnter={receiptDialog.preload}
        onFocus={receiptDialog.preload}
      >
        Wareneingang buchen
      </Button>
      <receiptDialog.Dialog order={order} lines={lines} open={open} onOpenChange={setOpen} />
    </>
  );
}
