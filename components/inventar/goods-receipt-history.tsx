import { RecordRow } from '@/components/shared/record-rows';
import type { GoodsReceipt } from '@/lib/inventory/goods-receipt-schemas';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import { formatBerlinDateTime } from '@/lib/utils';

/** What arrived of an order, oldest first: when, who booked it, and where each line went. */
export function GoodsReceiptHistory({
  receipts,
  workLabel,
}: {
  receipts: readonly GoodsReceipt[];
  /** The order's job or project, for lines booked straight onto it. */
  workLabel: string;
}) {
  return (
    <ul className="divide-y" aria-label="Wareneingänge">
      {receipts.map((receipt) => (
        <li key={receipt.id}>
          <RecordRow
            kind="history"
            date={formatBerlinDateTime(receipt.deliveredAt)}
            title={receipt.deliveryNoteNumber && `Lieferschein ${receipt.deliveryNoteNumber}`}
            lines={receipt.lines.map((line) => ({
              id: line.id,
              text: `${line.position}. ${line.shortText}: ${formatInventoryQuantity(line.quantity, line.unit, 3)} ${line.locationName ? `in ${line.locationName}` : `direkt auf ${workLabel}`}`,
            }))}
            closing={`Gebucht von ${receipt.createdByName}${receipt.fromDeliveryNote ? ' aus einem gelesenen Lieferschein' : ''}`}
          />
        </li>
      ))}
    </ul>
  );
}
