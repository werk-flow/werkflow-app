import Link from 'next/link';

import {
  invoicePath,
  kindLabel,
  numberLabel,
  refersToLabel,
  useInvoiceOpening,
} from '@/components/rechnungen/invoice-entry';
import { InvoiceStatusBadge } from '@/components/rechnungen/invoice-status-badge';
import { RecordRow } from '@/components/shared/record-rows';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { TextLink } from '@/components/ui/text-link';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import type { InvoicePage } from '@/lib/invoices/list-page';
import { formatGermanDate } from '@/lib/utils';
import { CustomerList, CustomerRows } from './customer-section-parts';

/**
 * The customer's last changed invoices, as the invoice list orders them. When it has more, the link opens
 * that list filtered to this customer, so none is hidden.
 */
export function ClientInvoicesSection({
  clientId,
  invoices,
}: {
  clientId: string;
  invoices: InvoicePage | null;
}) {
  if (!invoices || invoices.entries.length === 0)
    return (
      <Section
        title="Rechnungen"
        state={
          invoices
            ? {
                kind: 'empty',
                empty: {
                  title: 'Noch keine Rechnungen',
                  reason: 'Für diesen Kunden gibt es noch keine Rechnung.',
                  action: (
                    <Button variant="outline" asChild>
                      <Link href="/rechnungen">Zu den Rechnungen</Link>
                    </Button>
                  ),
                },
              }
            : { kind: 'failed', message: 'Die Rechnungen dieses Kunden konnten nicht geladen werden' }
        }
      />
    );
  return (
    <Section
      title="Rechnungen"
      count={invoices.total}
      state={{ kind: 'ready', content: <InvoiceRecordRows clientId={clientId} invoices={invoices} /> }}
    />
  );
}

function InvoiceRecordRows({ clientId, invoices }: { clientId: string; invoices: InvoicePage }) {
  const onOpen = useInvoiceOpening();
  return (
    <CustomerList>
      <CustomerRows>
        {invoices.entries.map((entry) => {
          const title = [numberLabel(entry), kindLabel(entry)].filter(Boolean).join(' · ');
          return (
            <RecordRow
              key={entry.id}
              kind="file"
              icon="offer"
              title={title}
              // The amount leads: a narrow row cuts the end of this line.
              meta={[
                formatScreenEuroCents(entry.grossCents),
                refersToLabel(entry),
                entry.recipientName && `Rechnung an ${entry.recipientName}`,
                `geändert ${formatGermanDate(entry.updatedAt)}`,
              ]
                .filter(Boolean)
                .join(' · ')}
              status={<InvoiceStatusBadge status={entry.status} submitted={entry.submitted} />}
              link={{
                href: invoicePath(entry),
                prefetch: false,
                onNavigate: () => onOpen(entry),
                'aria-label': `Rechnung öffnen: ${title}`,
              }}
            />
          );
        })}
      </CustomerRows>
      {invoices.total > invoices.entries.length && (
        <TextLink href={`/rechnungen?kunde=${clientId}`}>Alle {invoices.total} Rechnungen anzeigen</TextLink>
      )}
    </CustomerList>
  );
}
