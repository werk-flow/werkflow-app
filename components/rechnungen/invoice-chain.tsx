import { RecordRow } from '@/components/shared/record-rows';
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

/**
 * The invoices linked through Stornos and corrections, from the first original on, as dated rows: this
 * invoice is marked, the others open.
 */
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
