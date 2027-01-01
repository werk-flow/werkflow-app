'use client';

import { FileCheck2, Phone } from 'lucide-react';
import { type ReactNode, Suspense, useState } from 'react';

import { TextLink } from '@/components/ui/text-link';
import type { InvoicePhone } from '@/lib/invoices/invoice-payment-read';
import type { InvoicePayments } from '@/lib/invoices/invoice-payment-history';
import type { CustomerOpenItem } from '@/lib/invoices/open-items';
import { section } from '@/components/shared/record-groups';
import { KeptRecordRegion } from '@/components/shared/kept-record';
import { RecordPage } from '@/components/shared/record-page';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { InvoiceDeliveryState } from '@/lib/invoices/delivery-defaults';
import { PaymentFacts, PaymentSection, PaymentStep } from './invoice-payments';
import { PaymentDialog } from './open-item-payment';
import { INVOICE_WORK_TABLES, INVOICES_CRUMB, isInstalment, type InvoiceDetail } from '@/lib/invoices/types';
import { CANCEL_MODES, CancelInvoiceDialog, type CancelMode } from './invoice-cancel';
import { InvoiceChainRows } from './invoice-chain';
import { DeductionsContent } from './invoice-deductions';
import { InvoiceDeliverySection, InvoiceSendStep, useInvoiceSend } from './invoice-delivery';
import { InvoiceFactLink } from './invoice-fact-link';
import { InstalmentsContent } from './invoice-instalments';
import { InvoiceOriginalRow, useOriginalStep } from './invoice-issue';
import { InvoicePositions } from './invoice-positions-table';
import { IssuedSkonto } from './invoice-prepayment-skonto';
import { InvoiceTexts } from './invoice-texts';
import { InvoiceStatusBadge } from './invoice-status-badge';
import { InvoiceDeliverySkeleton, PaymentFactsSkeleton, PaymentSectionSkeleton } from './invoices-skeleton';

function issuedInvoiceFacts(
  invoice: InvoiceDetail,
  call: InvoicePhone,
  payments: Promise<InvoicePayments | null>,
) {
  const { client, recipient, work } = invoice;
  return [
    section(
      'kunde',
      'Kunde',
      <InvoiceFactLink kind="customer" href={`/kunden/${client.id}`} label={client.name} />,
    ),
    section(
      'empfaenger',
      'Rechnungsempfänger',
      <>
        <p className="font-semibold">{recipient.name}</p>
        {recipient.address && <p className="text-muted-foreground">{recipient.address}</p>}
      </>,
    ),
    section(
      'abrechnen-fuer',
      'Abrechnen für',
      work ? (
        <InvoiceFactLink kind="work" href={work.href} label={work.label} />
      ) : (
        <span className="text-muted-foreground">Ohne Bezug</span>
      ),
    ),

    ...(call === 'failed'
      ? [
          {
            id: 'telefon',
            title: 'Telefon',
            state: { kind: 'failed', message: 'Die Telefonnummer konnte nicht geladen werden' } as const,
          },
        ]
      : call
        ? [section('telefon', 'Telefon', <TextLink href={call.href}>{call.phone}</TextLink>)]
        : []),
    {
      id: 'zahlung',
      region: (
        <Suspense fallback={<PaymentFactsSkeleton />}>
          <PaymentFacts invoice={invoice} payments={payments} />
        </Suspense>
      ),
    },
  ];
}

function issuedPositions(invoice: InvoiceDetail) {
  return [
    section('positionen', 'Positionen', <InvoicePositions lines={invoice.lines} />, {
      count: invoice.lines.length,
    }),
    ...(invoice.allowances.length > 0
      ? [section('skonto', 'Skonto für Anzahlung', <IssuedSkonto invoice={invoice} />)]
      : []),
    ...(invoice.kind === 'schlussrechnung'
      ? [section('abzuege', 'Abzüge', <DeductionsContent invoice={invoice} />)]
      : []),
    ...(isInstalment(invoice.kind)
      ? [section('abschlaege', 'Anzahlungen und Abschläge', <InstalmentsContent invoice={invoice} />)]
      : []),
  ];
}
function issuedSide(invoice: InvoiceDetail, original: string | null) {
  return {
    ...((invoice.openingText || invoice.closingText) && {
      afterMain: [section('texte', 'Texte', <InvoiceTexts invoice={invoice} />)],
    }),
    ...(original && {
      afterFacts: [
        section('original', 'Original', <InvoiceOriginalRow issueDate={invoice.issueDate} href={original} />),
      ],
    }),
  };
}

/** „Korrigieren“ beside the title and „Stornieren“ in the menu, each as far as the caller may. */
function useCancelTools(invoice: InvoiceDetail, modes: readonly CancelMode[]) {
  const [open, setOpen] = useState<CancelMode | null>(null);
  // An invoice is cancelled at most once, so one key serves every opening: after a lost answer the server
  // recognizes the first request, whatever the office changed since.
  const [attemptKey] = useState(() => crypto.randomUUID());
  if (open && !modes.includes(open)) setOpen(null);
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
        attemptKey={attemptKey}
        onClose={() => setOpen(null)}
      />
    ),
  };
}

/** „Versand“ and the step to the first send, both once the page's delivery read answers. */
function useDeliveryRegions(
  invoice: InvoiceDetail,
  deliveries: Promise<InvoiceDeliveryState> | null,
  payment: ReactNode,
) {
  const send = useInvoiceSend(invoice.id);
  if (!deliveries) return { sends: [] };
  return {
    // Filing comes first. The delivery history chooses between the first send and payment.
    next: {
      region: (
        <Suspense fallback={null}>
          <InvoiceSendStep deliveries={deliveries} send={send}>
            {payment}
          </InvoiceSendStep>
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

type RecordProps = {
  invoice: InvoiceDetail;
  title: string;
  cancelModes: readonly CancelMode[];
  payments: Promise<InvoicePayments | null>;
  phone: InvoicePhone;
  deliveries: Promise<InvoiceDeliveryState> | null;
};

/**
 * An issued or cancelled invoice to read, send, correct and cancel. It has no field: nothing on it changes
 * any more. `cancelModes` says what the server lets the caller do, and `deliveries` is null while nothing
 * can have gone out, because the original is not filed.
 */
export function InvoiceRecord({ invoice, title, cancelModes, payments, phone, deliveries }: RecordProps) {
  // The facts show the customer's and recipient's names and the work's label, which other sessions change.
  useRealtimeRouterRefresh({
    tables: [
      'invoices',
      'clients',
      'document_deliveries',
      'open_item_signals',
      ...(invoice.work ? [INVOICE_WORK_TABLES[invoice.work.kind]] : []),
    ],
  });
  const { tools, dialog } = useCancelTools(invoice, cancelModes);
  const originalStep = useOriginalStep(invoice);
  const [payment, onPayment] = useState<CustomerOpenItem | null>(null);
  const { next, sends } = useDeliveryRegions(
    invoice,
    deliveries,
    <PaymentStep invoice={invoice} payments={payments} onPayment={onPayment} />,
  );
  const tel = phone && phone !== 'failed' && phone.href;
  const original = invoice.original?.filed ? `/dokumente?document=${invoice.original.documentId}` : null;
  const step = original ? next : originalStep;
  return (
    <>
      <RecordPage
        variant="standard"
        back={INVOICES_CRUMB}
        number={invoice.invoiceNumber ?? title}
        region={KeptRecordRegion}
        state={{
          kind: 'ready',
          title,
          badges: <InvoiceStatusBadge status={invoice.status} />,
          customer: invoice.client.name,
          ...tools,
          quick: [
            ...(original
              ? [{ id: 'original', label: 'Original öffnen', icon: FileCheck2, href: original }]
              : []),
            ...(tel ? [{ id: 'call', label: 'Anrufen', icon: Phone, href: tel }] : []),
          ],
          ...(step && { next: step }),
          main: [
            ...sends,
            {
              id: 'zahlungen',
              region: (
                <Suspense fallback={<PaymentSectionSkeleton />}>
                  <PaymentSection
                    invoice={invoice}
                    payments={payments}
                    onPayment={onPayment}
                    deliveries={deliveries}
                  />
                </Suspense>
              ),
            },
            ...issuedPositions(invoice),
          ],
          side: issuedSide(invoice, original),
          facts: issuedInvoiceFacts(invoice, phone, payments),
          ...(invoice.chain.length > 1 && {
            history: [section('verlauf', 'Storno und Korrektur', <InvoiceChainRows invoice={invoice} />)],
          }),
        }}
      />
      {dialog}
      {payment && <PaymentDialog item={payment} onClose={() => onPayment(null)} />}
    </>
  );
}
