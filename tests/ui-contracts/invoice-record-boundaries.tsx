import { type ComponentProps, useEffect, useState } from 'react';

import { InvoiceRecord } from '@/components/rechnungen/invoice-record';
import { KeptRecord } from '@/components/shared/kept-record';
import { BannerProvider } from '@/components/ui/banner';
import { stornoOf } from '@/lib/invoices/cancel-model';
import type { InvoiceDeliveryState } from '@/lib/invoices/delivery-defaults';
import type { InvoicePayments } from '@/lib/invoices/invoice-payment-history';
import type { InvoiceDetail } from '@/lib/invoices/types';
import { answeredRead, DELIVERIES, deliveryList } from './invoice-editor-boundaries';

// Issued invoices as the invoice page reads them, each with what makes its figures different: payment
// terms with Skonto, a Schlussrechnung with its Skonto für Anzahlung and deductions, the Stornorechnung
// of that one, a credit, a correction, an instalment among others, and one whose work was deleted.

const CUSTOMER = { id: '94000000-0000-4000-8000-000000000001', name: 'Familie Sommer' };
export const JOB = {
  kind: 'job',
  label: 'Auftrag AUF-2037-001 · Heizkörper tauschen',
  href: '/auftraege/AUF-2037-001',
} as const;

export const PLAIN: InvoiceDetail = {
  id: '96000000-0000-4000-8000-000000000101',
  invoiceNumber: 'RE-2037-101',
  status: 'ausgestellt',
  kind: 'rechnung',
  version: 3,
  issueDate: '2037-11-20',
  original: { documentId: '95000000-0000-4000-8000-000000000101', filed: true },
  cancels: null,
  cancellationReason: null,
  chain: [
    {
      id: '96000000-0000-4000-8000-000000000101',
      invoiceNumber: 'RE-2037-101',
      status: 'ausgestellt',
      kind: 'rechnung',
      issueDate: '2037-11-20',
    },
  ],
  instalments: [],
  instalmentCount: 0,
  deductions: [],
  deductibleCount: 0,
  nonDeductible: [],
  nonDeductibleCount: 0,
  allowances: [],
  prepaymentSkonto: null,
  serviceStart: '2037-11-02',
  serviceEnd: '2037-11-06',
  paymentDueDays: 14,
  discountDays: 7,
  discountBasisPoints: 200,
  orderReference: 'BE-4711',
  buyerReference: 'KST-900',
  openingText: 'Vielen Dank für den Auftrag. Wir berechnen die folgenden Leistungen:',
  closingText: 'Bitte überweise den Betrag auf das unten genannte Konto.',
  lineNetCents: 33_590,
  taxCents: 5782,
  grossCents: 39_372,
  client: CUSTOMER,
  recipient: {
    id: '94000000-0000-4000-8000-000000000002',
    name: 'Hausverwaltung Lindenhof GmbH',
    address: 'Hofweg 1, 10117 Berlin',
  },
  work: JOB,
  lines: [
    {
      name: 'Monteurstunde',
      description: 'Heizkörper im Dachgeschoss getauscht und entlüftet',
      quantity: '3.5',
      unit: 'hour',
      unitPriceCents: 7400,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      netCents: 25_900,
      source: { kind: 'leistung', id: 'l-7', number: 'L-7', name: 'Monteurstunde', archived: true },
    },
    {
      name: 'Rohrschelle',
      description: '',
      quantity: '20',
      unit: 'piece',
      unitPriceCents: 13_450,
      priceQuantity: 100,
      taxRateBasisPoints: 1900,
      netCents: 2690,
      source: null,
    },
    {
      name: 'Fachbuch zur Bedienung der Heizungsanlage',
      description: '',
      quantity: '1',
      unit: 'piece',
      unitPriceCents: 5000,
      priceQuantity: 1,
      taxRateBasisPoints: 700,
      netCents: 5000,
      source: null,
    },
  ],
};

const FINAL_ID = '96000000-0000-4000-8000-000000000201';
const STORNO_ID = '96000000-0000-4000-8000-000000000202';
const CORRECTION_ID = '96000000-0000-4000-8000-000000000203';
const CHAIN: InvoiceDetail['chain'] = [
  {
    id: FINAL_ID,
    invoiceNumber: 'RE-2037-201',
    status: 'storniert',
    kind: 'rechnung',
    issueDate: '2037-11-21',
  },
  {
    id: STORNO_ID,
    invoiceNumber: 'RE-2037-202',
    status: 'ausgestellt',
    kind: 'storno',
    issueDate: '2037-11-22',
  },
  { id: CORRECTION_ID, invoiceNumber: null, status: 'entwurf', kind: 'korrektur', issueDate: null },
];

/** Cancelled: a Schlussrechnung with 2 % Skonto für Anzahlung that deducted an Anzahlung and an Abschlag. */
export const FINAL = {
  ...PLAIN,
  id: FINAL_ID,
  invoiceNumber: 'RE-2037-201',
  status: 'storniert',
  kind: 'schlussrechnung',
  issueDate: '2037-11-21',
  chain: CHAIN,
  serviceEnd: '2037-11-02',
  discountDays: null,
  discountBasisPoints: null,
  orderReference: '',
  buyerReference: '',
  closingText: '',
  recipient: { ...CUSTOMER, address: null },
  lines: [
    {
      name: 'Badsanierung komplett',
      description: '',
      quantity: '1',
      unit: 'flat_rate',
      unitPriceCents: 1_000_000,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      netCents: 1_000_000,
      source: null,
    },
  ],
  allowances: [
    { taxRateBasisPoints: 1900, percentBasisPoints: 200, basisCents: 1_000_000, amountCents: 20_000 },
  ],
  deductions: [
    {
      invoiceId: '96000000-0000-4000-8000-000000000301',
      invoiceNumber: 'RE-2037-031',
      issueDate: '2037-09-15',
      kind: 'anzahlungsrechnung',
      taxRateBasisPoints: 1900,
      netCents: 300_000,
      taxCents: 57_000,
    },
    {
      invoiceId: '96000000-0000-4000-8000-000000000302',
      invoiceNumber: 'RE-2037-032',
      issueDate: '2037-10-15',
      kind: 'abschlagsrechnung',
      taxRateBasisPoints: 1900,
      netCents: 250_000,
      taxCents: 47_500,
    },
  ],
  lineNetCents: 430_000,
  taxCents: 81_700,
  grossCents: 511_700,
} satisfies InvoiceDetail;

/** The Stornorechnung of `FINAL` as the cancellation stores it: nothing due and no texts. */
const STORNO: InvoiceDetail = {
  ...FINAL,
  ...stornoOf(FINAL, 'Falsche Menge abgerechnet'),
  id: STORNO_ID,
  invoiceNumber: 'RE-2037-202',
  status: 'ausgestellt',
  issueDate: '2037-11-22',
};

/** Its lines take more back than they bill. It keeps the terms its draft had, and asks for no money. */
const CREDIT: InvoiceDetail = {
  ...PLAIN,
  invoiceNumber: 'RE-2037-104',
  lines: PLAIN.lines.slice(1, 2).map((line) => ({ ...line, quantity: '-20', netCents: -line.netCents })),
  lineNetCents: -2690,
  taxCents: -511,
  grossCents: -3201,
};

const CORRECTION: InvoiceDetail = {
  ...PLAIN,
  id: CORRECTION_ID,
  invoiceNumber: 'RE-2037-203',
  chain: CHAIN.map((entry) =>
    entry.id === CORRECTION_ID
      ? { ...entry, invoiceNumber: 'RE-2037-203', status: 'ausgestellt', issueDate: '2037-11-23' }
      : entry,
  ),
  issueDate: '2037-11-23',
  original: null,
};

export const INSTALMENT: InvoiceDetail = {
  ...PLAIN,
  id: '96000000-0000-4000-8000-000000000302',
  invoiceNumber: 'RE-2037-032',
  kind: 'abschlagsrechnung',
  issueDate: '2037-10-15',
  chain: [],
  instalments: [
    {
      id: '96000000-0000-4000-8000-000000000301',
      invoiceNumber: 'RE-2037-031',
      issueDate: '2037-09-15',
      kind: 'anzahlungsrechnung',
      status: 'storniert',
      lineNetCents: 300_000,
      grossCents: 357_000,
    },
    {
      id: '96000000-0000-4000-8000-000000000302',
      invoiceNumber: 'RE-2037-032',
      issueDate: '2037-10-15',
      kind: 'abschlagsrechnung',
      status: 'ausgestellt',
      lineNetCents: 33_590,
      grossCents: 39_372,
    },
  ],
  instalmentCount: 3,
};

type Example = Omit<ComponentProps<typeof InvoiceRecord>, 'deliveries' | 'payments' | 'phone'> & {
  /** Null while the original is not filed. */
  sends: InvoiceDeliveryState | null;
};

const SENT = deliveryList(DELIVERIES.entries.slice(-1));
const FAILED = deliveryList(DELIVERIES.entries.slice(0, 2));
const UNSENT = deliveryList([]);
/** A colleague recorded a letter after the page was read. */
const RESENT = deliveryList([
  ...SENT.entries.map((entry) => ({
    ...entry,
    id: '98000000-0000-4000-8000-000000000006',
    channel: 'manual' as const,
    recipient: null,
    subject: null,
    note: 'per Post am 26.11.',
    createdBy: 'Nina Muster',
  })),
  ...SENT.entries,
]);
const PLAIN_PAGE = {
  invoice: PLAIN,
  title: 'Rechnung RE-2037-101',
  cancelModes: ['correct', 'cancel'],
  sends: { list: SENT, sendMode: 'email' },
} satisfies Example;

/** What the page hands an issued invoice's record, one for each state it can stand in. */
const EXAMPLES = {
  plain: PLAIN_PAGE,
  paid: PLAIN_PAGE,
  discounts: PLAIN_PAGE,
  reversed: PLAIN_PAGE,
  'payment-error': PLAIN_PAGE,
  'phone-error': PLAIN_PAGE,
  'paid-unsent': { ...PLAIN_PAGE, sends: { list: UNSENT, sendMode: 'email' } },
  'failed-only': { ...PLAIN_PAGE, sends: { list: FAILED, sendMode: 'email' } },
  'earlier-uncertain': {
    ...PLAIN_PAGE,
    sends: {
      list: {
        ...deliveryList(FAILED.entries.slice(1), 50),
        earlierEmail: {
          state: 'failed',
          createdAt: '2037-11-19T12:00:00Z',
          sentAt: null,
          recipient: 'post@lindenhof.example',
        },
      },
      sendMode: 'email',
    },
  },
  'earlier-sent': {
    ...PLAIN_PAGE,
    sends: { list: { ...deliveryList(FAILED.entries, 49), earlierSent: true }, sendMode: 'email' },
  },
  sending: {
    ...PLAIN_PAGE,
    sends: {
      list: deliveryList(
        SENT.entries.map((entry) => ({
          ...entry,
          state: 'sending',
          retryFrom: '2037-11-20T09:10:00Z',
          retryUntil: '2037-11-21T08:00:00Z',
          sentAt: null,
          channel: 'email',
        })),
      ),
      sendMode: 'email',
    },
  },
  manual: {
    ...PLAIN_PAGE,
    sends: {
      list: deliveryList(SENT.entries.map((entry) => ({ ...entry, channel: 'manual', recipient: null }))),
      sendMode: 'email',
    },
  },

  unsent: { ...PLAIN_PAGE, sends: { list: UNSENT, sendMode: 'email' } },
  'unsent-post': { ...PLAIN_PAGE, sends: { list: UNSENT, sendMode: 'post' } },
  'unsent-unknown': { ...PLAIN_PAGE, sends: { list: UNSENT, sendMode: 'unknown' } },
  failed: { ...PLAIN_PAGE, sends: { list: DELIVERIES, sendMode: 'email' } },
  'sends-unread': { ...PLAIN_PAGE, sends: { list: null, sendMode: 'email' } },
  final: {
    invoice: FINAL,
    title: 'Schlussrechnung RE-2037-201',
    cancelModes: [],
    sends: { list: SENT, sendMode: null },
  },
  'final-unsent': {
    invoice: FINAL,
    title: 'Schlussrechnung RE-2037-201',
    cancelModes: [],
    sends: { list: UNSENT, sendMode: null },
  },
  storno: {
    invoice: STORNO,
    title: 'Stornorechnung RE-2037-202',
    cancelModes: [],
    sends: { list: SENT, sendMode: 'email' },
  },
  credit: { ...PLAIN_PAGE, invoice: CREDIT, title: 'Rechnung RE-2037-104', cancelModes: [] },
  correction: {
    invoice: CORRECTION,
    title: 'Rechnung RE-2037-203',
    cancelModes: ['correct', 'cancel'],
    sends: null,
  },
  instalment: {
    invoice: INSTALMENT,
    title: 'Abschlagsrechnung RE-2037-032',
    cancelModes: ['correct', 'cancel'],
    sends: { list: SENT, sendMode: 'email' },
  },
  orphan: {
    invoice: { ...INSTALMENT, work: null, instalments: [], instalmentCount: 0 },
    title: 'Abschlagsrechnung RE-2037-032',
    cancelModes: ['cancel'],
    sends: { list: SENT, sendMode: 'email' },
  },
} satisfies Record<string, Example>;

export type RecordExample = keyof typeof EXAMPLES;

/** The record a fixture name stands for, „invoice-record-unsent“, or null for another fixture. */
function recordExampleOf(fixture: string): RecordExample | null {
  const name = fixture.replace('invoice-record-', '');
  if (name === fixture) return null;
  return isExample(name) ? name : null;
}

function isExample(name: string): name is keyof typeof EXAMPLES {
  return name in EXAMPLES;
}

export function balance(
  invoice: InvoiceDetail,
  example: RecordExample | 'partial' | null,
): InvoicePayments | null {
  if (example === 'payment-error') return null;
  const owed = invoice.cancels || invoice.status === 'storniert' ? 0 : invoice.grossCents;
  const paid = example === 'paid' || example === 'paid-unsent' ? owed : example === 'partial' ? 10000 : 0;
  const receipt = { day: '2037-11-25', author: 'Mara Muster', note: null };
  if (example === 'discounts' || example === 'reversed') {
    const base = balance(invoice, 'partial');
    if (!base) throw new Error('Missing receipt');
    const reversed = example === 'reversed';
    return {
      ...base,
      paidCents: reversed ? 0 : 10000,
      openCents: reversed ? 38500 : 28500,
      skontoCents: 700,
      reductionCents: 172,
      reducibleCents: 38500,
      entries: [
        ...base.entries.map((entry) => ({
          ...entry,
          reversal: reversed ? { day: '2037-11-26', author: 'Nina Muster', note: 'Falsche Rechnung' } : null,
        })),
        {
          id: '98000000-0000-4000-8000-000000000102',
          kind: 'skonto',
          ...receipt,
          amountCents: 700,
          reversal: null,
        },
        {
          id: '98000000-0000-4000-8000-000000000103',
          kind: 'reduction',
          ...receipt,
          amountCents: 172,
          reversal: null,
          note: 'Kulanz',
        },
      ],
    };
  }
  return {
    entries: paid
      ? [
          {
            id: '98000000-0000-4000-8000-000000000101',
            kind: 'payment',
            ...receipt,
            amountCents: paid,
            reversal: null,
          },
        ]
      : [],
    owedCents: owed,
    paidCents: paid,
    reducibleCents: Math.max(0, owed),
    refundedCents: 0,
    reductionCents: 0,
    skontoCents: 0,
    openCents: Math.max(0, owed - paid),
    creditCents: Math.max(0, -owed),
    daysOverdue: owed > paid ? 24 : 0,
    dueDate: owed > 0 ? '2037-12-04' : null,
    agreedSkonto: owed > 0 ? { until: '2037-11-27', basisPoints: 200, amountCents: 787 } : null,
  };
}

declare global {
  interface Window {
    /** The page's next read of the invoice itself fails, or works again. */
    uiContractRecordRead: (read: 'failed' | 'same') => void;
    uiContractPaymentRefresh: (read: 'payment-error' | 'partial' | 'paid' | 'reversed') => void;
  }
}

export function InvoiceRecordContractFixture() {
  const example = recordExampleOf(window.uiContractFixture);
  const page: Example | null = example && EXAMPLES[example];
  const [payments, setPayments] = useState(() => answeredRead(balance(page?.invoice ?? PLAIN, example)));
  const [cancelled, setCancelled] = useState(false);
  const [failed, setFailed] = useState(false);
  const [deliveries, setDeliveries] = useState(() => page?.sends && answeredRead(page.sends));
  useEffect(() => {
    window.uiContractRecordRead = (read) => setFailed(read === 'failed');
    window.uiContractPaymentRefresh = (read) => setPayments(answeredRead(balance(PLAIN, read)));
    window.uiContractDeliveryRefresh = (read) => {
      setCancelled(read === 'cancelled');
      setDeliveries(
        answeredRead({
          list: read === 'failed' ? null : read === 'resent' ? RESENT : SENT,
          sendMode: read === 'cancelled' ? null : 'email',
        }),
      );
    };
  }, []);
  return (
    <BannerProvider>
      <main>
        {page && (
          <KeptRecord recordId={page.invoice.id} failed={failed}>
            <InvoiceRecord
              {...page}
              phone={
                example === 'phone-error'
                  ? 'failed'
                  : example === 'orphan'
                    ? null
                    : { phone: '030 12345678', href: 'tel:03012345678' }
              }
              payments={payments}
              cancelModes={cancelled ? [] : page.cancelModes}
              deliveries={deliveries ?? null}
            />
          </KeptRecord>
        )}
      </main>
    </BannerProvider>
  );
}
