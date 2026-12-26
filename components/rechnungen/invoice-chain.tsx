import Link from 'next/link';

import { RecordRow } from '@/components/shared/record-rows';
import { SectionTitle } from '@/components/shared/section-title';
import type { InvoiceChainEntry, InvoiceChainKind, InvoiceDetail } from '@/lib/invoices/types';
import { formatGermanDate } from '@/lib/utils';
import { InvoiceStatusBadge } from './invoice-status-badge';

const KIND_LABELS: Record<InvoiceChainKind, string> = {
  rechnung: 'Rechnung',
  storno: 'Stornorechnung',
  korrektur: 'Korrektur',
};

/** „Stornorechnung RE-2026-005“; a draft correction has no number yet. */
function entryLabel(entry: InvoiceChainEntry): string {
  return `${KIND_LABELS[entry.kind]} ${entry.invoiceNumber ?? 'ohne Nummer'}`;
}

type ChainInvoice = Pick<InvoiceDetail, 'id' | 'chain' | 'cancellationReason'>;

/** A Stornorechnung's reason. */
function CancellationReason({ invoice }: { invoice: ChainInvoice }) {
  return (
    invoice.cancellationReason && (
      <p className="text-sm wrap-anywhere">
        <span className="text-muted-foreground">Grund der Stornierung: </span>
        {invoice.cancellationReason}
      </p>
    )
  );
}

/** An issued invoice's chain as dated rows: this invoice is marked, the others open. */
export function InvoiceChainRows({ invoice }: { invoice: ChainInvoice }) {
  return (
    <>
      <CancellationReason invoice={invoice} />
      <ol className="divide-y">
        {invoice.chain.map((entry) => {
          const own = entry.id === invoice.id;
          return (
            <li key={entry.id} aria-current={own ? 'page' : undefined}>
              <RecordRow
                kind="dated"
                date={formatGermanDate(entry.issueDate, { empty: 'noch nicht ausgestellt' })}
                title={entryLabel(entry)}
                status={<InvoiceStatusBadge status={entry.status} />}
                {...(own ? { meta: 'diese Rechnung' } : { link: { href: `/rechnungen/${entry.id}` } })}
              />
            </li>
          );
        })}
      </ol>
    </>
  );
}

/**
 * A draft correction's card: the invoices linked through Stornos and corrections, from the first
 * original on, each with its number and state; this one is marked, the others open. Nothing for a lone invoice.
 */
export function InvoiceChain({ invoice }: { invoice: ChainInvoice }) {
  if (invoice.chain.length < 2) return null;
  return (
    <section aria-labelledby="invoice-chain-title" className="space-y-3 rounded-lg border bg-card p-4 sm:p-5">
      <SectionTitle id="invoice-chain-title">Storno und Korrektur</SectionTitle>
      <CancellationReason invoice={invoice} />
      <ol className="divide-y text-sm">
        {invoice.chain.map((entry) => (
          <li
            key={entry.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0"
          >
            {entry.id === invoice.id ? (
              <span className="font-medium tabular-nums" aria-current="page">
                {entryLabel(entry)}
              </span>
            ) : (
              <Link
                href={`/rechnungen/${entry.id}`}
                className="font-medium text-primary-text tabular-nums hover:underline"
              >
                {entryLabel(entry)}
              </Link>
            )}
            <InvoiceStatusBadge status={entry.status} />
            <span className="text-muted-foreground tabular-nums">
              {entry.issueDate ? `vom ${formatGermanDate(entry.issueDate)}` : 'noch nicht ausgestellt'}
            </span>
            {entry.id === invoice.id && <span className="text-muted-foreground">(diese Rechnung)</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}
