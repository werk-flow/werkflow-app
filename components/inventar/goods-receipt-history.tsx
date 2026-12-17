import { ListRow } from '@/components/ui/list-row';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import type { GoodsReceipt } from '@/lib/inventory/goods-receipt-schemas';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import { formatBerlinDateTime } from '@/lib/utils';

/** What arrived of an order, oldest first: when, who booked it, and where each line went. */
export function GoodsReceiptHistory({
  receipts,
  workLabel,
}: {
  /** Null when the history's read failed. */
  receipts: GoodsReceipt[] | null;
  /** The order's job or project, for lines booked straight onto it. */
  workLabel: string;
}) {
  if (receipts === null)
    return (
      <RegionLoadError title="Die Wareneingänge konnten nicht geladen werden">
        Die Bestellung und ihre Positionen sind aktuell.
      </RegionLoadError>
    );
  // Hidden while empty: each position says what is still open.
  if (receipts.length === 0) return null;
  return (
    <section className="space-y-3" aria-labelledby="order-receipts">
      <SectionTitle as="h2" id="order-receipts">
        Wareneingänge
      </SectionTitle>
      <ul className="space-y-2" aria-label="Wareneingänge">
        {receipts.map((receipt) => (
          <ListRow asChild key={receipt.id} className="items-start">
            <li>
              <div className="min-w-0 flex-1 space-y-1 wrap-anywhere">
                <p className="text-sm font-medium">
                  {formatBerlinDateTime(receipt.deliveredAt)}
                  {receipt.deliveryNoteNumber && ` · Lieferschein ${receipt.deliveryNoteNumber}`}
                </p>
                <p className="text-xs text-muted-foreground">
                  Gebucht von {receipt.createdByName}
                  {receipt.fromDeliveryNote && ' aus einem gelesenen Lieferschein'}
                </p>
                <ul className="space-y-0.5 text-sm">
                  {receipt.lines.map((line) => (
                    <li key={line.id}>
                      {`${line.position}. ${line.shortText}: ${formatInventoryQuantity(line.quantity, line.unit, 3)} `}
                      {line.locationName ? `in ${line.locationName}` : `direkt auf ${workLabel}`}
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          </ListRow>
        ))}
      </ul>
    </section>
  );
}
