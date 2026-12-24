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
          <RecordRow kind="history" date={formatBerlinDateTime(receipt.deliveredAt)}>
            {receipt.deliveryNoteNumber && (
              <p className="font-semibold">Lieferschein {receipt.deliveryNoteNumber}</p>
            )}
            <ul className="space-y-0.5">
              {receipt.lines.map((line) => (
                <li key={line.id}>
                  {`${line.position}. ${line.shortText}: ${formatInventoryQuantity(line.quantity, line.unit, 3)} `}
                  {line.locationName ? `in ${line.locationName}` : `direkt auf ${workLabel}`}
                </li>
              ))}
            </ul>
            <p className="mt-0.5 text-muted-foreground">
              Gebucht von {receipt.createdByName}
              {receipt.fromDeliveryNote && ' aus einem gelesenen Lieferschein'}
            </p>
          </RecordRow>
        </li>
      ))}
    </ul>
  );
}
