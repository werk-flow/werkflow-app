'use client';

import { PackagePlus } from 'lucide-react';
import { useState, type ReactElement } from 'react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { RecordAction } from '@/components/shared/record-actions';
import {
  canReceivePurchaseOrder,
  type PurchaseOrderDetail,
  type PurchaseOrderLine,
} from '@/lib/inventory/order-schemas';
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

/** The step that books a receipt, with its dialog. Null while the order takes none or no line has anything open. */
export function useGoodsReceipt(
  order: PurchaseOrderDetail,
): { action: RecordAction; dialog: ReactElement } | null {
  const [open, setOpen] = useState(false);
  const waiting = receiptDialog.useWaiting(open);
  const lines = canReceivePurchaseOrder(order.state) ? receivableLines(order) : [];
  if (lines.length === 0) return null;
  return {
    action: {
      id: 'wareneingang',
      label: 'Wareneingang buchen',
      icon: PackagePlus,
      pending: waiting,
      preload: receiptDialog.preload,
      onClick: () => {
        receiptDialog.preload();
        setOpen(true);
      },
    },
    dialog: <receiptDialog.Dialog order={order} lines={lines} open={open} onOpenChange={setOpen} />,
  };
}
