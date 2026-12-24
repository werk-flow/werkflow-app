import { type ComponentProps, useEffect, useState } from 'react';

import { InvoiceDraft } from '@/components/rechnungen/invoice-draft';
import { InvoiceDraftSkeleton } from '@/components/rechnungen/invoice-draft-skeleton';
import { InvoiceRecord } from '@/components/rechnungen/invoice-record';
import { InvoiceWaiting } from '@/components/rechnungen/invoice-release';
import { InvoicePageSkeleton } from '@/components/rechnungen/invoices-skeleton';
import { BannerProvider } from '@/components/ui/banner';
import type { DeliveryList } from '@/lib/delivery/delivery-types';
import type { InvoiceDetail } from '@/lib/invoices/types';
import { answeredDeliveries, DELIVERIES } from './invoice-editor-boundaries';

// Issued invoices as the invoice page reads them, each with what makes its figures different: payment
// terms with Skonto, a Schlussrechnung with its Skonto für Anzahlung and deductions, the Stornorechnung
// of that one, a correction, an instalment among others, and one whose work was deleted.

const CUSTOMER = { id: '94000000-0000-4000-8000-000000000001', name: 'Familie Sommer' };
const JOB = {
  kind: 'job',
  label: 'Auftrag AUF-2037-001 · Heizkörper tauschen',
  href: '/auftraege/AUF-2037-001',
} as const;

const PLAIN: InvoiceDetail = {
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
const FINAL: InvoiceDetail = {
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
};

/** The Stornorechnung of `FINAL`: its lines negated, its Skonto and deductions as the cancelled one had them. */
const STORNO: InvoiceDetail = {
  ...FINAL,
  id: STORNO_ID,
  invoiceNumber: 'RE-2037-202',
  status: 'ausgestellt',
  issueDate: '2037-11-22',
  cancels: { id: FINAL_ID, invoiceNumber: 'RE-2037-201', issueDate: '2037-11-21' },
  cancellationReason: 'Falsche Menge abgerechnet',
  lines: FINAL.lines.map((line) => ({ ...line, quantity: '-1', netCents: -line.netCents })),
  lineNetCents: -430_000,
  taxCents: -81_700,
  grossCents: -511_700,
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

const INSTALMENT: InvoiceDetail = {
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

/** Submitted for release: no number, no date, no original yet. */
const WAITING: InvoiceDetail = {
  ...PLAIN,
  id: '96000000-0000-4000-8000-000000000401',
  invoiceNumber: null,
  status: 'entwurf',
  issueDate: null,
  original: null,
  chain: [],
};

/** A Schlussrechnung that waits as the correction of a cancelled one, with the Skonto its Anzahlung reached. */
const WAITING_FINAL: InvoiceDetail = {
  ...FINAL,
  id: CORRECTION_ID,
  invoiceNumber: null,
  status: 'entwurf',
  issueDate: null,
  original: null,
  prepaymentSkonto: {
    tiers: [{ prepaymentShareBasisPoints: 3000, skontoBasisPoints: 200 }],
    conflict: false,
    prepaidNetCents: 300_000,
    workNetCents: 1_000_000,
    reached: { prepaymentShareBasisPoints: 3000, skontoBasisPoints: 200 },
    removed: false,
  },
  deductibleCount: 2,
  nonDeductible: [
    {
      kind: 'abschlagsrechnung',
      invoiceNumber: 'RE-2037-033',
      recipientName: 'Hausverwaltung Lindenhof GmbH',
    },
  ],
  nonDeductibleCount: 1,
};

type Example = Omit<ComponentProps<typeof InvoiceRecord>, 'deliveries'> & {
  /** Null while the original is not filed. */
  sends: { list: DeliveryList | null; sendMode: 'email' | 'post' | null } | null;
};

const SENT: DeliveryList = { total: 1, entries: DELIVERIES.entries.slice(-1) };
const UNSENT = { total: 0, entries: [] };
const PLAIN_PAGE = {
  invoice: PLAIN,
  title: 'Rechnung RE-2037-101',
  cancelModes: ['correct', 'cancel'],
  sends: { list: SENT, sendMode: 'email' },
} satisfies Example;

/** What the page hands an issued invoice's record, one for each state it can stand in. */
const EXAMPLES = {
  plain: PLAIN_PAGE,
  unsent: { ...PLAIN_PAGE, sends: { list: UNSENT, sendMode: 'email' } },
  'unsent-post': { ...PLAIN_PAGE, sends: { list: UNSENT, sendMode: 'post' } },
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

const SUBMISSION = { at: '2037-11-19T08:05:00Z', byName: 'Max Mustermann' };
/** An invoice that waits for its release, as the Admin and as Büro open it. */
const WAITING_EXAMPLES = {
  waiting: { invoice: WAITING, isAdmin: true },
  'waiting-buero': { invoice: WAITING, isAdmin: false },
  'waiting-final': { invoice: WAITING_FINAL, isAdmin: true },
};

type Draft = NonNullable<ComponentProps<typeof InvoiceDraft>['draft']>;
const DRAFT_PAGE = { invoice: WAITING, returned: null, submits: false, title: 'Rechnungsentwurf' };
/** A draft with its fields, as whoever issues invoices opens it and as Büro does while a release is required. */
const DRAFT_EXAMPLES = {
  draft: DRAFT_PAGE,
  'draft-typed': {
    ...DRAFT_PAGE,
    invoice: {
      ...WAITING,
      work: { ...JOB, label: 'Auftrag AUF-2037-001' },
      lines: WAITING.lines.map((line) => ({ ...line, source: null })),
    },
  },
  'draft-empty': { ...DRAFT_PAGE, invoice: { ...WAITING, lines: [], work: null } },
  'draft-returned': {
    ...DRAFT_PAGE,
    submits: true,
    returned: {
      at: '2037-11-19T08:05:00Z',
      byName: 'Max Mustermann',
      note: 'Leistungszeitraum prüfen',
      releaseOff: false,
    },
  },
  'draft-final': {
    ...DRAFT_PAGE,
    invoice: { ...WAITING_FINAL, version: 3 },
    title: 'Schlussrechnung',
  },
  'draft-instalment': {
    ...DRAFT_PAGE,
    invoice: { ...INSTALMENT, id: WAITING.id, invoiceNumber: null, status: 'entwurf', original: null },
    title: 'Abschlagsrechnung',
  },
} satisfies Record<string, Draft>;

declare global {
  interface Window {
    /** Renders the draft as its page's next read does: with another session's save, or failed. */
    uiContractDraftRead?: (read: 'newer' | 'failed' | 'same') => void;
  }
}

export type RecordExample =
  | keyof typeof EXAMPLES
  | keyof typeof WAITING_EXAMPLES
  | keyof typeof DRAFT_EXAMPLES
  | 'loading'
  | 'draft-loading';

/** The record a fixture name stands for, „invoice-record-unsent“, or null for another fixture. */
export function recordExampleOf(fixture: string): RecordExample | null {
  const name = fixture.replace('invoice-record-', '');
  if (name === fixture) return null;
  return name === 'loading' ||
    name === 'draft-loading' ||
    isExample(name, EXAMPLES) ||
    isExample(name, WAITING_EXAMPLES) ||
    isExample(name, DRAFT_EXAMPLES)
    ? name
    : null;
}

function isExample<T extends object>(name: string, examples: T): name is Extract<keyof T, string> {
  return name in examples;
}

function IssuedExample({ sends, ...page }: Example) {
  const [deliveries] = useState(() => sends && answeredDeliveries(sends));
  return <InvoiceRecord {...page} deliveries={deliveries} />;
}

function DraftExample({ draft }: { draft: Draft }) {
  const [read, setRead] = useState<Draft | null>(draft);
  useEffect(() => {
    const [line, ...lines] = draft.invoice.lines;
    const newer: Draft = {
      ...draft,
      invoice: {
        ...draft.invoice,
        version: draft.invoice.version + 1,
        lines: line ? [{ ...line, name: 'Meisterstunde' }, ...lines] : [],
      },
    };
    window.uiContractDraftRead = (next) =>
      setRead(next === 'failed' ? null : next === 'newer' ? newer : { ...draft });
  }, [draft]);
  return <InvoiceDraft draft={read} />;
}

export function InvoiceRecordContractFixture() {
  const example = recordExampleOf(window.uiContractFixture);
  return (
    <BannerProvider>
      <main>
        {!example || example === 'loading' ? (
          <InvoicePageSkeleton />
        ) : isExample(example, WAITING_EXAMPLES) ? (
          <InvoiceWaiting {...WAITING_EXAMPLES[example]} submission={SUBMISSION} title="Rechnungsentwurf" />
        ) : example === 'draft-loading' ? (
          <InvoiceDraftSkeleton title="Rechnungsentwurf" />
        ) : isExample(example, DRAFT_EXAMPLES) ? (
          <DraftExample draft={DRAFT_EXAMPLES[example]} />
        ) : (
          <IssuedExample {...EXAMPLES[example]} />
        )}
      </main>
    </BannerProvider>
  );
}
