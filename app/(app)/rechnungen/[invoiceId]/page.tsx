import { redirect } from 'next/navigation';

import type { CancelMode } from '@/components/rechnungen/invoice-cancel';
import { KeptRecord } from '@/components/shared/kept-record';
import { InvoiceDraft } from '@/components/rechnungen/invoice-draft';
import { InvoiceRecord } from '@/components/rechnungen/invoice-record';
import { InvoiceWaiting } from '@/components/rechnungen/invoice-waiting';
import { InvoicePageSkeleton } from '@/components/rechnungen/invoices-skeleton';
import { RecordPage } from '@/components/shared/record-page';
import { RouteRedirect } from '@/components/shared/route-redirect';
import { readInvoiceDeliveryState } from '@/lib/invoices/delivery-defaults';
import { readInvoicePayments, readInvoicePhone } from '@/lib/invoices/invoice-payment-read';
import { readInvoice } from '@/lib/invoices/reads';
import { issuesInvoices, type InvoiceRelease } from '@/lib/invoices/release';
import { readInvoiceRelease } from '@/lib/invoices/release-reads';
import {
  billsWorkChain,
  INVOICE_KIND_LABELS,
  INVOICES_CRUMB,
  invoiceDraftTitle,
  type InvoiceDetail,
} from '@/lib/invoices/types';
import { logError } from '@/lib/logging';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canAdminister } from '@/lib/org/can-administer';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { uuidSchema } from '@/lib/validation/uuid';

/** One invoice on its own route, so two drafts open in two tabs. */
export default async function InvoicePage({ params }: { params: Promise<{ invoiceId: string }> }) {
  const { membership, user } = await resolvePageMembership();
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  const role = membership.role;
  const param = uuidSchema.safeParse((await params).invoiceId);
  // As the database writes it, so a failed refresh keeps the invoice of an address in capitals.
  const invoiceId = param.data?.toLowerCase();
  const invoice = !invoiceId
    ? null
    : await readInvoice(membership.orgId, invoiceId).catch((error: unknown) => {
        logError('rechnung.read_failed', error);
        return 'failed' as const;
      });
  // The release state only of an invoice of the caller's organization: a foreign id reads nothing more.
  const phone =
    invoice && invoice !== 'failed' && invoice.status !== 'entwurf'
      ? readInvoicePhone(membership.orgId, invoice)
      : null;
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
      <KeptRecord recordId={invoiceId ?? ''} failed>
        <RecordPage
          variant="standard"
          back={INVOICES_CRUMB}
          fallback="Rechnung"
          state={{ kind: 'failed', message: 'Die Rechnung konnte nicht geladen werden' }}
        />
      </KeptRecord>
    );
  }
  const title = invoiceTitle(invoice);
  if (invoice.status === 'entwurf')
    return (
      <KeptRecord recordId={invoice.id} failed={false}>
        <InvoiceBeforeIssue invoice={invoice} release={release} role={role} title={title} />
      </KeptRecord>
    );
  // A cancelled invoice shows its history, also when its original was never filed and so never sent.
  const sendable = invoice.status === 'storniert' || invoice.original?.filed;
  return (
    <KeptRecord recordId={invoice.id} failed={false}>
      <InvoiceRecord
        key={invoice.id}
        invoice={invoice}
        title={title}
        payments={readInvoicePayments(user.id, membership.orgId, invoice.id)}
        phone={await phone}
        cancelModes={cancelModesOf(invoice, release, role)}
        deliveries={
          sendable
            ? readInvoiceDeliveryState({ orgId: membership.orgId, isManagerOrAbove: true }, invoice)
            : null
        }
      />
    </KeptRecord>
  );
}

/** The draft with its fields, or the record of one that waits for the Admin's release. */
function InvoiceBeforeIssue({
  invoice,
  release,
  role,
  title,
}: {
  invoice: InvoiceDetail;
  release: InvoiceRelease;
  role: 'admin' | 'buero';
  title: string;
}) {
  if (release.submission)
    return (
      <InvoiceWaiting
        invoice={invoice}
        submission={release.submission}
        title={title}
        isAdmin={canAdminister(role)}
      />
    );
  return (
    <InvoiceDraft
      invoice={invoice}
      returned={release.returned}
      submits={!issuesInvoices(role, release.required)}
      title={title}
    />
  );
}

/** „Abschlagsrechnung RE-2027-014“; a draft of a work's chain by its kind, its status badge says „Entwurf“. */
function invoiceTitle(invoice: InvoiceDetail): string {
  if (!invoice.invoiceNumber) return invoiceDraftTitle(invoice.kind);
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
