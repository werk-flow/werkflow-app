import { ListRow } from '@/components/ui/list-row';
import { ColumnsTableHeader } from '@/components/ui/skeleton-table';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import type { PurchaseOrderLine } from '@/lib/inventory/order-schemas';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import { PURCHASE_ORDER_LINE_COLUMNS } from './order-columns';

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
  const rows = lines.map((line) => ({
    line,
    reason: missingReason(line),
    converted: convertedLabel(line),
  }));
  return (
    <>
      <ul className="divide-y text-action md:hidden" aria-label="Positionen">
        {rows.map(({ line, reason, converted }) => (
          <ListRow asChild key={line.id} variant="record">
            <li>
              <div className="flex justify-between gap-4 text-sm font-semibold">
                <span className="min-w-0 wrap-anywhere">
                  {line.position}. {line.shortText}
                </span>
                <span className="shrink-0 tabular-nums">
                  {formatInventoryQuantity(line.quantity, line.unitText, 3)}
                </span>
              </div>
              <div className="mt-0.5 text-muted-foreground tabular-nums wrap-anywhere">
                {line.supplierArticleNumber && <p>Art.-Nr. {line.supplierArticleNumber}</p>}
                {reason && <p>{reason}</p>}
                {converted && <p>In Basiseinheit: {converted}</p>}
                <p>Geliefert: {receivedLabel(line)}</p>
                {line.priceCents !== null && <p>Netto-Preis: {orderLinePriceLabel(line)}</p>}
              </div>
            </li>
          </ListRow>
        ))}
      </ul>
      <div className="hidden md:block">
        <Table scrollLabel="Tabelle der Positionen">
          <ColumnsTableHeader columns={PURCHASE_ORDER_LINE_COLUMNS} />
          <TableBody>
            {rows.map(({ line, reason, converted }) => (
              <TableRow key={line.id}>
                <TableCell className="min-w-40 px-0 wrap-anywhere">
                  <span className="font-semibold">
                    {line.position}. {line.shortText}
                  </span>
                  {line.supplierArticleNumber && (
                    <span className="block text-xs text-muted-foreground">
                      Art.-Nr. {line.supplierArticleNumber}
                    </span>
                  )}
                  {reason && <span className="block text-xs text-muted-foreground">{reason}</span>}
                </TableCell>
                <TableCell numeric>
                  {formatInventoryQuantity(line.quantity, line.unitText, 3)}
                  {converted && <span className="block text-xs text-muted-foreground">= {converted}</span>}
                </TableCell>
                <TableCell numeric>{receivedLabel(line)}</TableCell>
                <TableCell numeric className="pr-0">
                  {orderLinePriceLabel(line)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
