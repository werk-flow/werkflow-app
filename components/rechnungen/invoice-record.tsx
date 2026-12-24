'use client';

import { FileCheck2 } from 'lucide-react';
import { Suspense, useState } from 'react';

import { RecordPage } from '@/components/shared/record-page';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { InvoiceDeliveryState } from '@/lib/invoices/delivery-defaults';
import { INVOICES_CRUMB, type InvoiceDetail } from '@/lib/invoices/types';
import { CANCEL_MODES, CancelInvoiceDialog, type CancelMode } from './invoice-cancel';
import { InvoiceDeliverySection, InvoiceSendStep, useInvoiceSend } from './invoice-delivery';
import { InvoiceOriginalRow, useOriginalStep } from './invoice-issue';
import { invoiceRegions, invoiceTables, recordSection } from './invoice-record-regions';
import { InvoiceStatusBadge } from './invoice-status-badge';
import { InvoiceDeliverySkeleton } from './invoices-skeleton';

/** „Korrigieren“ beside the title and „Stornieren“ in the menu, each as far as the caller may. */
function useCancelTools(invoice: InvoiceDetail, modes: readonly CancelMode[]) {
  const [open, setOpen] = useState<CancelMode | null>(null);
  const tool = (mode: CancelMode) => ({
    id: mode,
    label: CANCEL_MODES[mode].label,
    icon: CANCEL_MODES[mode].icon,
    onClick: () => setOpen(mode),
  });
  return {
    tools: {
      ...(modes.includes('correct') && { action: tool('correct') }),
      ...(modes.includes('cancel') && { menu: [{ ...tool('cancel'), danger: true }] }),
    },
    dialog: open && invoice.invoiceNumber && (
      <CancelInvoiceDialog
        invoice={{ id: invoice.id, invoiceNumber: invoice.invoiceNumber }}
        mode={open}
        onClose={() => setOpen(null)}
      />
    ),
  };
}

/** „Versand“ and the step to the first send, both once the page's delivery read answers. */
function useDeliveryRegions(invoice: InvoiceDetail, deliveries: Promise<InvoiceDeliveryState> | null) {
  const send = useInvoiceSend(invoice.id);
  if (!deliveries) return { sends: [] };
  return {
    // The step shows only once it is known that nobody sent the invoice yet.
    next: {
      region: (
        <Suspense fallback={null}>
          <InvoiceSendStep deliveries={deliveries} send={send} />
        </Suspense>
      ),
    },
    sends: [
      {
        id: 'versand',
        region: (
          <Suspense fallback={<InvoiceDeliverySkeleton />}>
            <InvoiceDeliverySection
              invoiceId={invoice.id}
              invoiceNumber={invoice.invoiceNumber ?? ''}
              deliveries={deliveries}
              send={send}
            />
          </Suspense>
        ),
      },
    ],
  };
}

/**
 * An issued or cancelled invoice to read, send, correct and cancel. It has no field: nothing on it changes
 * any more. `cancelModes` says what the server lets the caller do, and `deliveries` is null while nothing
 * can have gone out, because the original is not filed.
 */
export function InvoiceRecord({
  invoice,
  title,
  cancelModes,
  deliveries,
}: {
  invoice: InvoiceDetail;
  title: string;
  cancelModes: readonly CancelMode[];
  deliveries: Promise<InvoiceDeliveryState> | null;
}) {
  // The facts show the customer's and recipient's names and the work's label, which other sessions change.
  useRealtimeRouterRefresh({
    tables: [...invoiceTables(invoice), 'document_deliveries'],
  });
  const { tools, dialog } = useCancelTools(invoice, cancelModes);
  const originalStep = useOriginalStep(invoice);
  const { main, texts, facts, history } = invoiceRegions(invoice);
  const { next, sends } = useDeliveryRegions(invoice, deliveries);
  const original = invoice.original?.filed ? `/dokumente?document=${invoice.original.documentId}` : null;
  const step = original ? next : originalStep;
  return (
    <>
      <RecordPage
        variant="standard"
        back={INVOICES_CRUMB}
        number={invoice.invoiceNumber ?? title}
        state={{
          kind: 'ready',
          title,
          badges: <InvoiceStatusBadge status={invoice.status} />,
          customer: invoice.client.name,
          ...tools,
          ...(original && {
            quick: [{ id: 'original', label: 'Original öffnen', icon: FileCheck2, href: original }],
          }),
          ...(step && { next: step }),
          main: [...sends, ...main],
          side: {
            ...texts,
            ...(original && {
              afterFacts: [
                recordSection(
                  'original',
                  'Original',
                  <InvoiceOriginalRow issueDate={invoice.issueDate} href={original} />,
                ),
              ],
            }),
          },
          facts,
          ...history,
        }}
      />
      {dialog}
    </>
  );
}
