import Link from 'next/link';

import { SectionTitle } from '@/components/shared/section-title';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { INVOICE_KIND_LABELS, isInstalment, type InvoiceDetail } from '@/lib/invoices/types';
import { formatGermanDate } from '@/lib/utils';
import { InvoiceStatusBadge } from './invoice-status-badge';
import { EmptyState } from '@/components/ui/empty-state';

type InstalmentsInvoice = Pick<InvoiceDetail, 'id' | 'kind' | 'work' | 'instalments' | 'instalmentCount'>;

/** An instalment draft's card of its work's issued instalments. Nothing for a plain Rechnung. */
export function InvoiceInstalments({ invoice }: { invoice: InstalmentsInvoice }) {
  if (!isInstalment(invoice.kind)) return null;
  return (
    <section
      aria-labelledby="invoice-instalments-title"
      className="space-y-3 rounded-lg border bg-card p-4 sm:p-5"
    >
      <SectionTitle id="invoice-instalments-title">Anzahlungen und Abschläge</SectionTitle>
      <InstalmentsContent invoice={invoice} />
    </section>
  );
}

/**
 * Every issued Anzahlungs- and Abschlagsrechnung of the instalment's Auftrag
 * or Projekt, oldest first: number, Rechnungsdatum, kind, net and gross, and
 * whether it is cancelled.
 */
export function InstalmentsContent({ invoice }: { invoice: InstalmentsInvoice }) {
  if (invoice.work) return <InstalmentList invoice={invoice} workName={invoice.work.label} />;
  // A deleted work clears its invoices' link, so no list of its instalments remains.
  return (
    <p className="text-sm text-muted-foreground">
      Der Auftrag oder das Projekt dieser Rechnung wurde gelöscht. Seine Anzahlungen und Abschläge lassen sich
      hier nicht mehr zeigen.
    </p>
  );
}

/** The work's issued instalments, or a sentence when it has none yet. */
function InstalmentList({
  invoice,
  workName,
}: {
  invoice: Pick<InvoiceDetail, 'id' | 'instalments' | 'instalmentCount'>;
  workName: string;
}) {
  return (
    <div className="space-y-3">
      {invoice.instalments.length === 0 ? (
        <EmptyState
          size="compact"
          title="Noch keine Anzahlung und kein Abschlag."
          reason={`Für ${workName} ist noch keine solche Rechnung ausgestellt.`}
          nextStep="Jede ausgestellte erscheint hier."
        />
      ) : (
        <>
          <p className="text-sm text-muted-foreground wrap-anywhere">Ausgestellt für {workName}:</p>
          <ol className="divide-y text-sm">
            {invoice.instalments.map((entry) => {
              const label = `${INVOICE_KIND_LABELS[entry.kind]} ${entry.invoiceNumber}`;
              return (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0"
                >
                  {entry.id === invoice.id ? (
                    <span className="font-medium tabular-nums" aria-current="page">
                      {label}
                    </span>
                  ) : (
                    <Link
                      href={`/rechnungen/${entry.id}`}
                      className="font-medium text-primary-text tabular-nums hover:underline"
                    >
                      {label}
                    </Link>
                  )}
                  <InvoiceStatusBadge status={entry.status} />
                  <span className="text-muted-foreground tabular-nums">
                    vom {formatGermanDate(entry.issueDate)}
                  </span>
                  <span className="tabular-nums sm:ml-auto">
                    <span className="text-muted-foreground">netto </span>
                    {formatEuroCents(entry.lineNetCents)}
                    <span className="text-muted-foreground"> · brutto </span>
                    {formatEuroCents(entry.grossCents)}
                  </span>
                </li>
              );
            })}
          </ol>
          {invoice.instalmentCount > invoice.instalments.length && (
            <p className="text-sm text-muted-foreground">
              Die {invoice.instalments.length} ältesten von {invoice.instalmentCount} Rechnungen sind
              aufgeführt.
            </p>
          )}
        </>
      )}
    </div>
  );
}
