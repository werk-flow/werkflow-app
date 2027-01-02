import { formatScreenEuroCents, formatTaxRate } from '@/lib/document-rendering/format';
import type { DraftAmounts } from '@/lib/invoices/amounts';
import { taxRateBasisPoints } from '@/lib/invoicing/calculate';
import { cn } from '@/lib/utils';

/**
 * Netto, the VAT per rate on the sum of that rate's lines, Brutto. Null
 * amounts while a line cannot be read: the editor then names the field.
 */
export function InvoiceTotals({
  amounts,
  record = false,
}: {
  amounts: DraftAmounts | null;
  /** Under an invoice's lines the last amount takes a section title's size. */
  record?: boolean;
}) {
  return (
    <section aria-label="Summen" className="ml-auto w-full max-w-sm space-y-1 text-sm tabular-nums">
      {amounts === null ? (
        <p className="text-muted-foreground">Die Summen erscheinen, sobald jede Position lesbar ist.</p>
      ) : (
        <dl className="space-y-1">
          <div className="flex justify-between gap-4">
            <dt>Summe netto</dt>
            <dd className="shrink-0">{formatScreenEuroCents(amounts.totals.lineNetCents)}</dd>
          </div>
          {amounts.taxSubtotals.map((row) => {
            const rate = taxRateBasisPoints(row.tax);
            return (
              <div
                key={`${row.tax.category}-${rate}`}
                className="flex justify-between gap-4 text-muted-foreground"
              >
                <dt>
                  USt. {formatTaxRate(rate)} auf {formatScreenEuroCents(row.basisCents)}
                </dt>
                <dd className="shrink-0">{formatScreenEuroCents(row.taxCents)}</dd>
              </div>
            );
          })}
          <div
            className={cn('flex justify-between gap-4 border-t pt-1 font-semibold', record && 'text-base')}
          >
            <dt>Gesamt brutto</dt>
            <dd className="shrink-0">{formatScreenEuroCents(amounts.totals.grossCents)}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}
