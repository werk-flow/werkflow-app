import { redirect } from 'next/navigation';

import type { CancelMode } from '@/components/rechnungen/invoice-cancel';
import { InvoiceDraft } from '@/components/rechnungen/invoice-draft';
import { InvoiceRecord } from '@/components/rechnungen/invoice-record';
import { InvoiceWaiting } from '@/components/rechnungen/invoice-release';
import { InvoicePageSkeleton } from '@/components/rechnungen/invoices-skeleton';
import { RecordPage } from '@/components/shared/record-page';
import { RouteRedirect } from '@/components/shared/route-redirect';
import { readInvoiceDeliveryState } from '@/lib/invoices/delivery-defaults';
import { readInvoice } from '@/lib/invoices/reads';
import { draftActionOf, issuesInvoices, type InvoiceRelease } from '@/lib/invoices/release';
import { readInvoiceRelease } from '@/lib/invoices/release-reads';
import {
  billsWorkChain,
  INVOICE_KIND_LABELS,
  INVOICES_CRUMB,
  type InvoiceDetail,
} from '@/lib/invoices/types';
import { logError } from '@/lib/logging';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { uuidSchema } from '@/lib/validation/uuid';

/** One invoice on its own route, so two drafts open in two tabs. */
export default async function InvoicePage({ params }: { params: Promise<{ invoiceId: string }> }) {
  const { membership } = await resolvePageMembership();
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  const role = membership.role;
  const invoiceId = uuidSchema.safeParse((await params).invoiceId);
  const invoice = !invoiceId.success
    ? null
    : await readInvoice(membership.orgId, invoiceId.data).catch((error: unknown) => {
        logError('rechnung.read_failed', error);
        return 'failed' as const;
      });
  // The release state only of an invoice of the caller's organization: a foreign id reads nothing more.
  const release =
    invoice && invoice !== 'failed'
      ? await readInvoiceRelease(membership.orgId, invoice.id).catch((error: unknown) => {
          logError('rechnung.release_read_failed', error);
          return null;
        })
      : null;
  // No invoice id, another organization's invoice, or one that is gone: back to the list.
  if (!invoice) {
    return (
      <RouteRedirect href="/rechnungen">
        <InvoicePageSkeleton />
      </RouteRedirect>
    );
  }

  if (invoice === 'failed' || !release) {
    return (
      <RecordPage
        variant="standard"
        back={INVOICES_CRUMB}
        fallback="Rechnung"
        state={{ kind: 'failed', message: 'Die Rechnung konnte nicht geladen werden' }}
      />
    );
  }
  const title = invoiceTitle(invoice);
  if (invoice.status === 'entwurf') {
    const action = draftActionOf(role, release);
    return release.submission ? (
      <InvoiceWaiting
        invoice={invoice}
        submission={release.submission}
        title={title}
        isAdmin={action === 'release'}
      />
    ) : (
      <InvoiceDraft
        invoice={invoice}
        returned={release.returned}
        submits={action === 'submit'}
        title={title}
      />
    );
  }
  // A cancelled invoice shows its history, also when its original was never filed and so never sent.
  const sendable = invoice.status === 'storniert' || invoice.original?.filed;
  return (
    <InvoiceRecord
      invoice={invoice}
      title={title}
      cancelModes={cancelModesOf(invoice, release, role)}
      deliveries={
        sendable
          ? readInvoiceDeliveryState({ orgId: membership.orgId, isManagerOrAbove: true }, invoice)
          : null
      }
    />
  );
}

/** „Abschlagsrechnung RE-2027-014“; a draft of a work's chain by its kind, its status badge says „Entwurf“. */
function invoiceTitle(invoice: InvoiceDetail): string {
  if (!invoice.invoiceNumber) {
    return billsWorkChain(invoice.kind) ? INVOICE_KIND_LABELS[invoice.kind] : 'Rechnungsentwurf';
  }
  return `${invoice.cancels ? 'Stornorechnung' : INVOICE_KIND_LABELS[invoice.kind]} ${invoice.invoiceNumber}`;
}

/**
 * An issued invoice that is no Stornorechnung and no credit (cancel_invoice refuses a negative total) is
 * cancelled or corrected by whoever issues invoices.
 */
function cancelModesOf(
  invoice: InvoiceDetail,
  release: InvoiceRelease,
  role: 'admin' | 'buero',
): readonly CancelMode[] {
  if (
    !issuesInvoices(role, release.required) ||
    invoice.status !== 'ausgestellt' ||
    invoice.cancels ||
    invoice.grossCents < 0 ||
    !invoice.invoiceNumber
  ) {
    return [];
  }
  // An instalment or Schlussrechnung whose Auftrag or Projekt was deleted is only cancelled: its correction
  // could not be issued.
  return !billsWorkChain(invoice.kind) || invoice.work !== null ? ['correct', 'cancel'] : ['cancel'];
}
