import Link from 'next/link';

import { SectionTitle } from '@/components/shared/section-title';
import { formatEuroCents, formatTaxRate } from '@/lib/document-rendering/format';
import { draftAmounts, type DraftAmounts } from '@/lib/invoices/amounts';
import { allowancePercentOf } from '@/lib/invoices/prepayment-skonto';
import {
  INVOICE_KIND_LABELS,
  MAX_DEDUCTED_INSTALMENTS,
  type InvoiceDeductionEntry,
  type InvoiceDetail,
} from '@/lib/invoices/types';
import { formatGermanDate } from '@/lib/utils';

type DeductionsInvoice = Pick<
  InvoiceDetail,
  | 'kind'
  | 'status'
  | 'cancels'
  | 'work'
  | 'lines'
  | 'deductions'
  | 'allowances'
  | 'deductibleCount'
  | 'nonDeductible'
  | 'nonDeductibleCount'
>;

/**
 * The amounts after the Skonto für Anzahlung and the deductions; a Stornorechnung's lines are negated, so
 * its deductions are too, and the same percentage negates its Skonto. Null while a line cannot be read.
 */
function amountsOf(invoice: DeductionsInvoice): DraftAmounts | null {
  const deductions = invoice.cancels
    ? invoice.deductions.map((entry) => ({ ...entry, netCents: -entry.netCents, taxCents: -entry.taxCents }))
    : invoice.deductions;
  try {
    return draftAmounts(invoice.lines, deductions, allowancePercentOf(invoice.allowances));
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/**
 * A Schlussrechnung's deductions: each Anzahlungs- and Abschlagsrechnung of
 * its Auftrag or Projekt with its net and VAT per rate as issued, then the
 * whole work, the deducted sum and what is left to pay. A draft shows what
 * the work's issued, uncancelled instalments give now; the issue freezes them.
 * Its Stornorechnung shows the same deductions, reversed with the work.
 */
export function InvoiceDeductions({ invoice }: { invoice: DeductionsInvoice }) {
  if (invoice.kind !== 'schlussrechnung') return null;
  return (
    <section
      aria-labelledby="invoice-deductions-title"
      className="space-y-3 rounded-lg border bg-card p-4 sm:p-5"
    >
      <SectionTitle id="invoice-deductions-title">Abzüge</SectionTitle>
      <DeductionsContent invoice={invoice} />
    </section>
  );
}

/** What „Abzüge“ says, for the draft's card and the issued invoice's section. */
export function DeductionsContent({ invoice }: { invoice: DeductionsInvoice }) {
  const draft = invoice.status === 'entwurf';
  const amounts = amountsOf(invoice);
  return (
    <div className="space-y-3">
      {draft && !invoice.work ? (
        <p className="text-sm text-muted-foreground">
          Der Auftrag oder das Projekt dieser Schlussrechnung wurde gelöscht. Ohne ihn lassen sich keine
          Anzahlungen und Abschläge abziehen.
        </p>
      ) : invoice.deductions.length === 0 ? (
        <p className="text-sm text-muted-foreground wrap-anywhere">
          {draft
            ? `Für ${invoice.work?.label ?? 'diese Arbeit'} ist keine Anzahlung und kein Abschlag ausgestellt, der abzuziehen wäre.`
            : `Diese ${invoice.cancels ? 'Stornorechnung' : 'Schlussrechnung'} zieht keine Anzahlung und keinen Abschlag ab.`}
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {draft
              ? 'Beim Ausstellen werden alle ausgestellten, nicht stornierten Anzahlungen und Abschläge mit ihrer Umsatzsteuer abgezogen, bezahlt oder nicht. Stand jetzt:'
              : invoice.cancels
                ? 'Die stornierte Schlussrechnung zog diese Rechnungen mit ihrer Umsatzsteuer ab; die Stornorechnung hebt die Gesamtleistung und die Abzüge auf:'
                : 'Abgezogen mit ihrer Umsatzsteuer, wie ausgestellt:'}
          </p>
          <DeductionList deductions={invoice.deductions} />
          {draft && invoice.deductibleCount > MAX_DEDUCTED_INSTALMENTS && (
            <p className="text-sm text-destructive">
              Der Auftrag hat {invoice.deductibleCount} Anzahlungen und Abschläge. Eine Schlussrechnung zieht
              höchstens {MAX_DEDUCTED_INSTALMENTS} ab.
            </p>
          )}
        </>
      )}
      {draft && invoice.nonDeductibleCount > 0 && (
        <p className="text-sm text-muted-foreground wrap-anywhere">
          Nicht abgezogen, weil an einen anderen Kunden oder Rechnungsempfänger gestellt:{' '}
          {invoice.nonDeductible
            .map(
              (entry) => `${INVOICE_KIND_LABELS[entry.kind]} ${entry.invoiceNumber} (${entry.recipientName})`,
            )
            .join(', ')}
          . Prüfe, ob du sie stornieren musst, bevor du die Schlussrechnung ausstellst.
          {invoice.nonDeductibleCount > invoice.nonDeductible.length &&
            ` Die ${invoice.nonDeductible.length} ältesten von ${invoice.nonDeductibleCount} Rechnungen sind aufgeführt.`}
        </p>
      )}
      {/* Only over the work's lines and every instalment: a remainder of part of them would mislead. */}
      {amounts && invoice.lines.length > 0 && invoice.deductibleCount <= MAX_DEDUCTED_INSTALMENTS && (
        <>
          {draft && (
            <p className="text-sm text-muted-foreground sm:text-right">Stand der letzten Speicherung</p>
          )}
          <DeductionTotals amounts={amounts} storno={invoice.cancels !== null} />
        </>
      )}
    </div>
  );
}

/** One row per instalment, oldest first, with its net and VAT per rate. */
function DeductionList({ deductions }: { deductions: readonly InvoiceDeductionEntry[] }) {
  const byInvoice = Map.groupBy(deductions, (entry) => entry.invoiceId);
  return (
    <ol className="divide-y text-sm">
      {[...byInvoice.entries()].map(([invoiceId, rows]) => {
        const [first] = rows;
        if (!first) return null;
        return (
          <li
            key={invoiceId}
            className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0"
          >
            <Link
              href={`/rechnungen/${invoiceId}`}
              className="font-medium text-primary-text tabular-nums hover:underline"
            >
              {INVOICE_KIND_LABELS[first.kind]} {first.invoiceNumber}
            </Link>
            <span className="text-muted-foreground tabular-nums">
              vom {formatGermanDate(first.issueDate)}
            </span>
            <span className="space-y-0.5 tabular-nums sm:ml-auto sm:text-right">
              {rows.map((row) => (
                <span key={row.taxRateBasisPoints} className="block">
                  <span className="text-muted-foreground">netto </span>
                  {formatEuroCents(row.netCents)}
                  <span className="text-muted-foreground">
                    {' '}
                    · USt. {formatTaxRate(row.taxRateBasisPoints)}{' '}
                  </span>
                  {formatEuroCents(row.taxCents)}
                </span>
              ))}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The whole work after any Skonto, the deducted sum and what is left, gross; the VAT left per rate. */
function DeductionTotals({ amounts, storno }: { amounts: DraftAmounts; storno: boolean }) {
  const { undeducted, totals } = amounts;
  const skonto = undeducted.allowanceCents !== 0;
  return (
    <dl
      aria-label="Restbetrag"
      className="ml-auto w-full max-w-sm space-y-1 border-t pt-2 text-sm tabular-nums"
    >
      {skonto && (
        <>
          <div className="flex justify-between gap-4">
            <dt>Gesamtleistung netto</dt>
            <dd className="shrink-0">{formatEuroCents(undeducted.lineNetCents)}</dd>
          </div>
          <div className="flex justify-between gap-4 text-muted-foreground">
            <dt>{storno ? 'Skonto für Anzahlung' : 'abzüglich Skonto für Anzahlung'}</dt>
            <dd className="shrink-0">{formatEuroCents(-undeducted.allowanceCents)}</dd>
          </div>
        </>
      )}
      <div className="flex justify-between gap-4">
        <dt>{skonto ? 'Gesamtleistung brutto nach Skonto' : 'Gesamtleistung brutto'}</dt>
        <dd className="shrink-0">{formatEuroCents(undeducted.grossCents)}</dd>
      </div>
      <div className="flex justify-between gap-4 text-muted-foreground">
        <dt>{storno ? 'Anzahlungen und Abschläge' : 'abzüglich Anzahlungen und Abschläge'}</dt>
        <dd className="shrink-0">{formatEuroCents(totals.grossCents - undeducted.grossCents)}</dd>
      </div>
      <div className="flex justify-between gap-4 text-muted-foreground">
        <dt>darin Umsatzsteuer</dt>
        <dd className="shrink-0">{formatEuroCents(totals.taxCents)}</dd>
      </div>
      <div className="flex justify-between gap-4 font-semibold">
        <dt>{storno ? 'Betrag der Stornorechnung' : 'Zu zahlen'}</dt>
        <dd className="shrink-0">{formatEuroCents(totals.grossCents)}</dd>
      </div>
    </dl>
  );
}
