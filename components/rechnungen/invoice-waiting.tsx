'use client';

import { FileText, Stamp, Undo2 } from 'lucide-react';
import { useState } from 'react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { KeptRecordRegion } from '@/components/shared/kept-record';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { section, type RecordStep } from '@/components/shared/record-groups';
import { RecordPage } from '@/components/shared/record-page';
import { useHydrated } from '@/hooks/use-hydrated';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { IssueFinding } from '@/lib/invoices/issue-model';
import { issuedTerms } from '@/lib/invoices/issued-terms';
import { hasPrepaymentSkonto } from '@/lib/invoices/prepayment-skonto';
import type { InvoiceRelease } from '@/lib/invoices/release';
import { INVOICE_WORK_TABLES, INVOICES_CRUMB, type InvoiceDetail } from '@/lib/invoices/types';
import { issuedGrossCentsOf } from '@/lib/invoices/unusual';
import { formatBerlinDateTime } from '@/lib/utils';
import { invoicePreviewHref, IssueFindings, useIssueConfirmation } from './invoice-issue';
import { PrepaymentSkontoContent } from './invoice-prepayment-skonto';
import { billedFacts, billedPositions, billedTexts, invoiceHistory } from './invoice-record-regions';
import { ReturnInvoiceDialog } from './invoice-release';
import { InvoiceStatusBadge } from './invoice-status-badge';
import { WAITING_DETAIL } from './invoice-waiting-skeleton';

/**
 * An invoice that waits for the Admin's release, to read: nobody changes it until then. The Admin releases
 * it, returns it or opens its preview in the next step; Büro reads there who submitted it and when.
 */
export function InvoiceWaiting({
  invoice,
  submission,
  title,
  isAdmin,
}: {
  invoice: InvoiceDetail;
  submission: NonNullable<InvoiceRelease['submission']>;
  title: string;
  isAdmin: boolean;
}) {
  // The facts show the customer's and recipient's names and the work's label, which other sessions change.
  useRealtimeRouterRefresh({
    tables: ['invoices', 'clients', ...(invoice.work ? [INVOICE_WORK_TABLES[invoice.work.kind]] : [])],
  });
  // What the last „Freigeben“ found at fault; the invoice keeps waiting.
  const [findings, setFindings] = useState<IssueFinding[]>([]);
  const [open, setOpen] = useState<'release' | 'return' | null>(null);
  // Who is no Admin any more keeps no dialog of the Admin's.
  if (!isAdmin && open !== null) setOpen(null);
  const confirmation = useIssueConfirmation({ invoice, onFindings: setFindings, releasing: true });
  const changeRelease = (next: boolean) => {
    confirmation.onOpenChange(next);
    setOpen(next ? 'release' : null);
  };
  // The server's HTML shows the steps before their handlers are there.
  const disabled = !useHydrated();
  const next = waitingStep({
    invoiceId: invoice.id,
    submission,
    isAdmin,
    disabled,
    onRelease: () => changeRelease(true),
    onReturn: () => setOpen('return'),
  });
  return (
    <>
      <RecordPage
        variant="standard"
        back={INVOICES_CRUMB}
        fallback={title}
        region={KeptRecordRegion}
        state={{
          kind: 'ready',
          title,
          badges: <InvoiceStatusBadge status={invoice.status} submitted />,
          customer: invoice.client.name,
          feedback: <IssueFindings findings={findings} />,
          next,
          main: billedPositions(
            invoice,
            hasPrepaymentSkonto(invoice) ? <PrepaymentSkontoContent invoice={invoice} /> : null,
          ),
          side: billedTexts(invoice),
          facts: [
            ...billedFacts(invoice),
            section('zahlung', 'Leistung und Zahlung', <MetadataFacts fields={termsAtIssue(invoice)} />),
          ],
          ...invoiceHistory(invoice),
        }}
      />
      <ConfirmActionDialog
        open={open === 'release'}
        onOpenChange={changeRelease}
        title={confirmation.title}
        description={confirmation.description}
        confirmLabel={confirmation.confirmLabel}
        confirmDisabled={confirmation.confirmDisabled}
        onConfirm={confirmation.onConfirm}
      >
        {confirmation.children}
      </ConfirmActionDialog>
      {open === 'return' && <ReturnInvoiceDialog invoice={invoice} onClose={() => setOpen(null)} />}
    </>
  );
}

/**
 * The terms the invoice will state: what is left to pay after Skonto and deductions decides whether it says
 * by when. Without that total, with more instalments than one invoice deducts, the saved one decides.
 */
const termsAtIssue = (invoice: InvoiceDetail) =>
  issuedTerms({ ...invoice, grossCents: issuedGrossCentsOf(invoice) ?? invoice.grossCents });

/** Who submitted the invoice and when, with what the Admin does next; Büro only reads it. */
function waitingStep({
  invoiceId,
  submission,
  isAdmin,
  disabled,
  onRelease,
  onReturn,
}: {
  invoiceId: string;
  submission: NonNullable<InvoiceRelease['submission']>;
  isAdmin: boolean;
  disabled: boolean;
  onRelease: () => void;
  onReturn: () => void;
}): RecordStep {
  const by = submission.byName ? ` von ${submission.byName}` : '';
  const title = `Zur Freigabe vorgelegt${by} am ${formatBerlinDateTime(submission.at)}.`;
  if (!isAdmin) return { title, detail: WAITING_DETAIL.buero };
  return {
    title,
    detail: WAITING_DETAIL.admin,
    action: { id: 'release', label: 'Freigeben', icon: Stamp, disabled, onClick: onRelease },
    secondary: [
      { id: 'return', label: 'Zurückgeben', icon: Undo2, disabled, onClick: onReturn },
      { id: 'preview', label: 'Vorschau', icon: FileText, href: invoicePreviewHref(invoiceId), newTab: true },
    ],
  };
}
