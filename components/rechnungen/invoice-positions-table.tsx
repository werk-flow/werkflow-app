import { ListRow } from '@/components/ui/list-row';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { formatScreenEuroCents, formatTaxRate } from '@/lib/document-rendering/format';
import { INVENTORY_UNITS } from '@/lib/inventory/units';
import { draftAmountsOrNull } from '@/lib/invoices/amounts';
import { quantityInput } from '@/lib/invoices/draft-form';
import type { InvoiceDetail } from '@/lib/invoices/types';
import { InvoiceLineSourceNote } from './invoice-line-source-note';
import { InvoicePositionsHeader } from './invoice-positions-skeleton';
import { InvoiceTotals } from './invoice-totals';

type Line = InvoiceDetail['lines'][number];

/** A long description leaves the figures beside the name. */
const TOP = { verticalAlign: 'top' } as const;

/** „3,5 Std“ */
export function billedQuantity(line: Pick<Line, 'quantity' | 'unit'>): string {
  const unit = INVENTORY_UNITS.find((entry) => entry.code === line.unit)?.shortLabel ?? line.unit;
  return `${quantityInput(line.quantity)} ${unit}`;
}

/** „74,00 €“, or „134,50 € je 100“ where the price stands for several units. */
function billedPrice(line: Line): string {
  const price = formatScreenEuroCents(line.unitPriceCents);
  return line.priceQuantity === 1 ? price : `${price} je ${line.priceQuantity}`;
}

/** What a line bills beyond its name, and the catalog entry it came from. */
function LineDetails({ line }: { line: Line }) {
  return (
    <>
      {line.description && <p className="whitespace-pre-line text-muted-foreground">{line.description}</p>}
      {line.source && <InvoiceLineSourceNote source={line.source} />}
    </>
  );
}

/** An issued invoice's lines with their amounts, and the totals under them: a table, on a phone one row each. */
export function InvoicePositions({ lines }: { lines: readonly Line[] }) {
  const amounts = draftAmountsOrNull(lines);
  const net = (index: number) => {
    const cents = amounts?.lineNetCents[index];
    return cents === undefined ? null : formatScreenEuroCents(cents);
  };
  return (
    <div className="space-y-3">
      <ol className="divide-y text-sm md:hidden">
        {lines.map((line, index) => (
          <ListRow asChild key={index} variant="record" className="space-y-1 py-3 first:pt-0">
            <li>
              <div className="flex justify-between gap-4 font-semibold">
                <span className="min-w-0 wrap-anywhere">
                  {index + 1}. {line.name}
                </span>
                <span className="shrink-0 tabular-nums">{net(index) ?? '–'}</span>
              </div>
              <p className="text-action text-muted-foreground tabular-nums">
                {billedQuantity(line)} · {billedPrice(line)} · USt. {formatTaxRate(line.taxRateBasisPoints)}
              </p>
              <LineDetails line={line} />
            </li>
          </ListRow>
        ))}
      </ol>
      <div className="hidden md:block">
        <Table scrollLabel="Tabelle der Positionen">
          <InvoicePositionsHeader />
          <TableBody>
            {lines.map((line, index) => (
              <TableRow key={index}>
                <TableCell style={TOP} className="px-0 text-muted-foreground tabular-nums">
                  {index + 1}
                </TableCell>
                <TableCell style={TOP} className="wrap-anywhere">
                  <p className="font-semibold">{line.name}</p>
                  <LineDetails line={line} />
                </TableCell>
                <TableCell numeric style={TOP}>
                  {billedQuantity(line)}
                </TableCell>
                <TableCell numeric style={TOP}>
                  {billedPrice(line)}
                </TableCell>
                <TableCell numeric style={TOP}>
                  {formatTaxRate(line.taxRateBasisPoints)}
                </TableCell>
                <TableCell numeric style={TOP} className="pr-0 font-semibold">
                  {net(index)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <InvoiceTotals record amounts={amounts} />
    </div>
  );
}
