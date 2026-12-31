import type { DialogInventoryEntry } from './dialog-inventory';
const incomingReviewRoute = '/rechnungen/eingang/[supplierInvoiceId]';

export const INVOICE_DIALOG_INVENTORY = {
  'components/rechnungen/open-item-offset.tsx#OffsetDialog|Gutschrift verrechnen': {
    audits: [
      { route: '/rechnungen/eingang/[supplierInvoiceId]', role: 'admin', opener: 'commercial.offset' },
    ],
  },
  'components/rechnungen/reverse-payment-dialog.tsx#ReversePaymentDialog|{title}': {
    audits: [{ route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.reverse-payment' }],
  },
  'components/rechnungen/open-item-payment.tsx#PaymentDialog|{title}': {
    audits: [{ route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.payment' }],
  },
  'components/rechnungen/create-invoice-dialog.tsx#CreateInvoiceDialog|Rechnung erstellen': {
    audits: [{ route: '/rechnungen', role: 'admin', opener: 'commercial.invoice' }],
  },
  'components/rechnungen/invoice-header.tsx#DeleteInvoiceDraftButton|{`Entwurf für „${invoice.client.name}“ löschen?`}':
    {
      audits: [{ route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-delete' }],
    },
  'components/rechnungen/invoice-delivery-dialogs.tsx#SendInvoiceEmailDialog|Rechnung per E-Mail senden': {
    audits: [{ route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-send' }],
  },
  'components/rechnungen/invoice-delivery-dialogs.tsx#ManualDeliveryDialog|Als manuell versendet markieren': {
    audits: [{ route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-sent-manually' }],
  },
  'components/rechnungen/invoice-cancel.tsx#CancelInvoiceDialog|{copy.title(invoice.invoiceNumber)}': {
    audits: [
      { route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-cancel' },
      { route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-correct' },
    ],
  },
  "components/rechnungen/invoice-issue.tsx#IssueInvoiceButton|{releasing ? 'Rechnung freigeben und ausstellen?' : 'Rechnung ausstellen?'}":
    {
      audits: [
        { route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-issue' },
        { route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-release' },
      ],
    },
  'components/rechnungen/invoice-release.tsx#ReturnInvoiceDialog|Rechnung zurückgeben?': {
    audits: [{ route: '/rechnungen/[invoiceId]', role: 'admin', opener: 'commercial.invoice-return' }],
  },
  "components/rechnungen/release-queue.tsx#BatchReleaseDialog|{entries.length === 1 ? 'Eine Rechnung freigeben?' : `${entries.length} Rechnungen freigeben?`}":
    {
      audits: [{ route: '/rechnungen/freigabe', role: 'admin', opener: 'commercial.invoice-batch-release' }],
    },
  'components/rechnungen/incoming/order-choice.tsx#InvoiceOrderChoice|Bestellung zuordnen': {
    audits: [{ route: incomingReviewRoute, role: 'admin', opener: 'commercial.invoice-order' }],
  },
  'components/rechnungen/incoming/decision-dialog.tsx#InvoiceDecisionDialog|{copy.title}': {
    audits: [
      {
        route: incomingReviewRoute,
        role: 'admin',
        opener: 'commercial.incoming-dispute',
      },
      {
        route: incomingReviewRoute,
        role: 'admin',
        opener: 'commercial.incoming-reject',
      },
      {
        route: incomingReviewRoute,
        role: 'admin',
        opener: 'commercial.incoming-reopen',
      },
    ],
  },
  'components/rechnungen/incoming/values-form.tsx#useReviewExit|Ungespeicherte Änderungen verwerfen?': {
    audits: [{ route: incomingReviewRoute, role: 'admin', opener: 'commercial.incoming-discard' }],
  },
  'components/rechnungen/incoming/supplier-dialog.tsx#InvoiceSupplierDialog|Lieferant zuordnen': {
    audits: [{ route: incomingReviewRoute, role: 'admin', opener: 'commercial.incoming-supplier' }],
  },
} as const satisfies Record<string, DialogInventoryEntry>;
