import { RecordTable } from '@/components/shared/record-table';
import type { PurchaseOrderLine } from '@/lib/inventory/order-schemas';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import { ORDER_LINE_HEADERS, ORDER_LINES_LABEL } from './order-columns';

const formatCents = (cents: number): string =>
  (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

/** „12,90 € je 10 Stück“, or „—“ for a line without a price. */
function orderLinePriceLabel(line: PurchaseOrderLine): string {
  if (line.priceCents === null) return '—';
  return line.priceQuantity === 1
    ? `${formatCents(line.priceCents)} je ${line.unitText}`
    : `${formatCents(line.priceCents)} je ${line.priceQuantity} ${line.unitText}`;
}

/** „40 von 100 Meter“, or „—“ for a line that does not count in base units. */
function receivedLabel(line: PurchaseOrderLine): string {
  if (line.baseQuantity === null || line.baseUnit === null) return '—';
  const received = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 }).format(
    line.receivedBaseQuantity,
  );
  return `${received} von ${formatInventoryQuantity(line.baseQuantity, line.baseUnit, 3)}`;
}

/** Why the line cannot arrive yet: the step above sends the reader here. */
function missingReason(line: PurchaseOrderLine): string | null {
  if (line.itemId === null) return 'Kein Artikel zugeordnet';
  if (line.baseQuantity === null || line.baseUnit === null) return 'Einheit passt nicht zum Artikel';
  return null;
}

/** What the line counts in the article's base unit; null where that says the ordered quantity again. */
function convertedLabel(line: PurchaseOrderLine): string | null {
  if (line.baseQuantity === null || line.baseUnit === null) return null;
  if (line.baseQuantity === line.quantity && line.baseUnit === line.unit) return null;
  return formatInventoryQuantity(line.baseQuantity, line.baseUnit, 3);
}

/** An order's lines: a table, on a phone one row each. */
export function PurchaseOrderLines({ lines }: { lines: readonly PurchaseOrderLine[] }) {
  return (
    <RecordTable
      label={ORDER_LINES_LABEL}
      headers={ORDER_LINE_HEADERS}
      rows={lines.map((line) => {
        const reason = missingReason(line);
        const converted = convertedLabel(line);
        const quantity = formatInventoryQuantity(line.quantity, line.unitText, 3);
        const received = receivedLabel(line);
        const price = orderLinePriceLabel(line);
        const known = [line.supplierArticleNumber && `Art.-Nr. ${line.supplierArticleNumber}`, reason];
        return {
          id: line.id,
          title: `${line.position}. ${line.shortText}`,
          amount: quantity,
          details: [
            ...known,
            converted && `In Basiseinheit: ${converted}`,
            `Geliefert: ${received}`,
            line.priceCents !== null && `Netto-Preis: ${price}`,
          ],
          second: known,
          cells: [
            { value: quantity, second: converted && `= ${converted}` },
            { value: received },
            { value: price },
          ],
        };
      })}
    />
  );
}
