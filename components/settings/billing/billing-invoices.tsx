'use client';

import { useState } from 'react';

import type { FormGroupProps } from '@/components/shared/form-body';
import { FormGroup } from '@/components/shared/form-layout';
import { Button } from '@/components/ui/button';
import { useBusyIds } from '@/hooks/use-busy-id';
import { describeFailure } from '@werkflow/copy/action-messages';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import { loadDocument } from '@/lib/navigation/document-load';
import { formatGermanDate, formatGermanDateRange } from '@/lib/utils';
import { openWerkflowInvoice } from '@/lib/werkflow-billing/billing-actions';
import { WERKFLOW_BILLING_MESSAGES } from '@/lib/werkflow-billing/billing-messages';
import type { WerkflowInvoiceView } from '@/lib/werkflow-billing/billing-view';
import { INVOICE_PDF, BillingInvoiceRow, BillingInvoiceRows, INVOICES_GROUP } from './billing-parts';

const NO_INVOICES = {
  title: 'Noch keine Rechnungen',
  reason: 'WerkFlow hat dir noch nichts berechnet.',
  nextStep: 'Jede Rechnung erscheint hier, sobald sie gestellt ist.',
} as const;
const DOWNLOAD_FAILED = 'Die Rechnung konnte nicht geöffnet werden. Versuche es erneut.';

/** What the invoice was for: its lines, as the original names them. */
function purposeOf(invoice: WerkflowInvoiceView): string {
  const lines = invoice.lineNames.length > 0 ? invoice.lineNames.join(', ') : 'WerkFlow';
  return invoice.isStorno ? `Storno: ${lines}` : lines;
}

function detailsOf({ number, issueDate, servicePeriod }: WerkflowInvoiceView): string {
  const issued = `Nr. ${number} vom ${formatGermanDate(issueDate)}`;
  return servicePeriod
    ? `${issued} · Zeitraum ${formatGermanDateRange(servicePeriod.start, servicePeriod.end)}`
    : issued;
}

/** Opens an original through a short-lived signed URL; a refusal stays on its row. */
function useInvoiceDownload(organizationId: string) {
  const downloads = useBusyIds();
  const [refusals, setRefusals] = useState<ReadonlyMap<string, string>>(new Map());
  const download = async (invoiceId: string) => {
    setRefusals((current) => new Map([...current].filter(([id]) => id !== invoiceId)));
    const result = await downloads
      .run(invoiceId, () => openWerkflowInvoice(organizationId, invoiceId))
      .catch(() => ({ success: false, error: 'invoice_download_failed' }) as const);
    if (result.success) {
      loadDocument(result.url);
      return;
    }
    const message = describeFailure(result.error, WERKFLOW_BILLING_MESSAGES, DOWNLOAD_FAILED);
    setRefusals((current) => new Map(current).set(invoiceId, message));
  };
  return { download, isDownloading: downloads.isBusy, refusals };
}

/** Every invoice WerkFlow issued to the organization, newest first, each with its PDF. */
export function BillingInvoices({
  organizationId,
  invoices,
  stale,
}: {
  organizationId: string;
  invoices: readonly WerkflowInvoiceView[];
  stale: NonNullable<FormGroupProps['stale']>;
}) {
  const { download, isDownloading, refusals } = useInvoiceDownload(organizationId);
  const rows = invoices.map((invoice) => (
    <BillingInvoiceRow
      key={invoice.id}
      purpose={purposeOf(invoice)}
      storno={invoice.isStorno}
      details={detailsOf(invoice)}
      amount={formatScreenEuroCents(invoice.grossCents)}
      error={refusals.get(invoice.id) ?? null}
      pdf={
        <Button
          type="button"
          variant="outline"
          size="sm"
          pending={isDownloading(invoice.id)}
          aria-label={`Rechnung ${invoice.number} als PDF herunterladen`}
          onClick={() => void download(invoice.id)}
        >
          {INVOICE_PDF}
        </Button>
      }
    />
  ));
  return (
    <FormGroup
      id={INVOICES_GROUP.id}
      title={INVOICES_GROUP.title}
      description={INVOICES_GROUP.description}
      first={false}
      covered={stale.stale}
      primary={false}
      stale={stale}
      state={
        rows.length === 0
          ? { kind: 'empty', empty: NO_INVOICES }
          : { kind: 'read', content: <BillingInvoiceRows>{rows}</BillingInvoiceRows> }
      }
    />
  );
}
