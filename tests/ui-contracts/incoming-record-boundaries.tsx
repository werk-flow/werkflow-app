import type { SupplierPayments } from '@/lib/incoming-invoices/payment-read';
import {
  comparisonFixture,
  comparedLine,
  unmatchedLine,
} from '@/lib/testing/fixtures/supplier-invoice-comparison';
import type { SupplierInvoiceComparison } from '@/lib/incoming-invoices/comparison-read';
import { creditSnapshot } from './incoming-credit-boundaries';
import { reversalSnapshot, withSetOff } from './incoming-reversal-boundaries';
import { holdWrite } from './held-write-boundary';
import { Activity, useEffect, useState } from 'react';
import { IncomingRecord } from '@/components/rechnungen/incoming/record';
import { BannerProvider } from '@/components/ui/banner';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { ContractPathname } from './service-boundaries';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

type ComparisonState = 'loading' | 'failed' | 'missing' | 'fits' | 'supplier' | 'credit';
type ComparisonCase =
  | 'unknown'
  | 'shared'
  | 'incompatible'
  | 'reference'
  | 'many'
  | 'filled'
  | 'thousand'
  | 'suffixed';
declare global {
  interface Window {
    comparisonMode?: ComparisonState | ComparisonCase;
    invoiceHidden?: boolean;
    invoiceRevision?: number;
    invoiceState?: InvoiceRecord['state'];
    invoiceDay?: string | null;
    recordMode:
      | 'skonto'
      | 'disputed'
      | 'filled'
      | 'scan'
      | 'failed'
      | 'missing'
      | 'expired'
      | 'waiting'
      | 'photo'
      | 'unsupported'
      | 'clean'
      | 'proposal'
      | 'mismatch'
      | 'unnumbered'
      | 'standard'
      | 'pdf-scan'
      | 'xml'
      | 'xml-failed';
  }
}
const id = '40000000-0000-4000-8000-000000000001';
const other = '40000000-0000-4000-8000-000000000002';
const registered_at = '2026-12-18T10:00:00Z';
const event = {
  event_type: 'registered',
  state: 'to_check',
  version: 1,
  reason: null,
  duplicate_of_ids: [],
  created_at: registered_at,
  actor_name: 'Kim Meyer',
  value_source: 'structured',
  supplier_proposed: false,
  changed: null,
} satisfies InvoiceRecord['history'][number];
const record: InvoiceRecord = {
  id,
  state: 'to_check',
  version: 2,
  registered_at,
  document: { id: other, name: 'NL-204518.pdf', mime_type: 'application/pdf' },
  values: {
    kind: 'invoice',
    seller_name: 'Handel Nord',
    supplier_name: 'Handel Nord',
    supplier_id: id,
    supplier_proposed: false,
    value_source: 'structured',
    seller_vat_id: 'DE999000637',
    seller_tax_number: null,
    invoice_number: 'NL-204518',
    issue_date: '2026-12-18',
    due_date: '2027-01-17',
    skonto_until: '2027-01-01',
    service_start: null,
    service_end: null,
    order_number: 'B-77',
    net_cents: 125000,
    tax_cents: 23750,
    gross_cents: 148750,
    prepaid_cents: null,
    taxes: [{ tax_category: 'S', tax_rate_basis_points: 1900, net_cents: 125000, tax_cents: 23750 }],
    lines: [
      {
        position: 1,
        article_number: '4711',
        name: 'Kupferrohr',
        description: null,
        order_number: null,
        quantity: '100',
        unit: 'MTR',
        unit_price_cents: '1250',
        price_quantity: '1',
        net_cents: 125000,
        tax_category: 'S',
        tax_rate_basis_points: 1900,
      },
    ],
  },
  reading: { rule_check: 'passed', findings: [] },
  duplicates: [],
  approval_refusal: null,
  history: [
    event,
    {
      ...event,
      version: 2,
      event_type: 'reviewed',
      created_at: '2026-12-19T10:00:00Z',
      changed: { skonto_until: '2027-01-01' },
    },
  ],
  next_to_check_id: null,
  other_to_check_count: 0,
};
export async function readInBackground() {
  if (window.recordMode === 'expired') {
    window.recordMode = 'clean';
    return { success: false, error: 'load_failed' };
  }
  if (window.recordMode === 'waiting')
    await new Promise((resolve) => window.addEventListener('sign-preview', resolve, { once: true }));
  return { success: true, signedUrl: 'http://localhost/contract.pdf' };
}
export const getDocumentSignedUrl = () => readInBackground();
export const getDocumentViewSignedUrl = () => readInBackground();
export async function linkSupplierInvoiceOrder(input: unknown) {
  if (await holdWrite('link', input)) throw new Error('answer lost');
  window.comparisonMode = 'fits';
  window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  return { success: true };
}

function comparisonAnswer(invoice: InvoiceRecord): Promise<SupplierInvoiceComparison | null> | undefined {
  // The database leaves a reversed link out of the comparison.
  const unlinked = window.comparisonMode && window.invoiceEntries?.undone.order !== undefined;
  const linked = window.comparisonMode === 'missing' && invoice.version === 3;
  const mode = unlinked ? 'missing' : linked ? 'fits' : window.comparisonMode;
  if (!mode || !invoice.values) return;
  if (mode === 'credit') {
    invoice.values = { ...invoice.values, kind: 'credit_note' };
    return;
  }
  if (mode === 'loading')
    return new Promise((resolve) =>
      window.addEventListener('comparison-failed', () => resolve(null), { once: true }),
    );
  if (mode === 'failed') return Promise.resolve(null);
  const answer = { ...comparisonFixture };
  if (mode === 'supplier' || mode === 'missing') {
    invoice.values = { ...invoice.values, order_number: null, supplier_id: mode === 'supplier' ? null : id };
    answer.lines = [unmatchedLine];
  }
  if (mode === 'filled') {
    answer.net_cents = 12300;
    answer.gross_cents = window.unknownCredit ? null : 14637;
    answer.taxes = [{ net_cents: 12300, tax_cents: 2337, tax_category: 'S', tax_rate_basis_points: 1900 }];
    answer.left_out = { names: ['Lieferung frei Baustelle'], net_cents: 6000 };
    const order_number = 'B-2026-0214';
    const pipe = comparedLine({
      order_number,
      line_name: 'Kupferrohr 22 × 1,0 mm, Stange 5 m',
      base_unit: 'meter',
      order_unit: 'm',
      stated_unit: 'MTR',
      ordered_quantity: '40',
      received_quantity: '30',
      stated_quantity: '40',
      invoiced_quantity: '40',
      unit_price_cents: '980',
      order_price_cents: 980,
      findings: ['more_than_received'],
    });
    const pump = comparedLine({
      order_number,
      line_name: 'Hocheffizienzpumpe 25-60, 180 mm',
      line_id: other,
      line_position: 2,
      unit_price_cents: '28400',
      findings: ['price_higher'],
    });
    const freight = comparedLine({
      ...unmatchedLine,
      line_id: id,
      line_position: 3,
      line_name: 'Lieferung frei Baustelle',
      stated_quantity: '1',
      stated_unit: 'pauschal',
      unit_price_cents: '6000',
      findings: ['article_not_on_order'],
    });
    const line_id = '41270000-0000-4000-8000-000000000004';
    const fourth = comparedLine({ order_number, line_position: 4, line_id });
    answer.lines = [pipe, pump, freight, fourth];
    invoice.values = { ...invoice.values, order_number };
  }
  if (mode === 'thousand') {
    const fewer = comparedLine({ received_quantity: '1', findings: ['more_than_received'] });
    answer.lines = [{ ...fewer, price_quantity: '1000', order_price_quantity: 1000 }];
  }
  if (mode === 'unknown') {
    const prices = { unit_price_cents: null, order_price_cents: null };
    answer.lines = [comparedLine({ ...prices, findings: ['price_unknown'] })];
  }
  if (mode === 'reference') {
    const lines = invoice.values.lines.map((line) => ({ ...line, order_number: 'AB 999' }));
    invoice.values = { ...invoice.values, lines };
    answer.lines = [unmatchedLine];
  }
  if (mode === 'incompatible') {
    answer.other_invoices = [{ id: other, invoice_number: 'R-517' }];
    const dozen = { stated_unit: 'DZN', counted_in: null, invoiced_quantity: null };
    answer.lines = [
      comparedLine({ ...dozen, other_invoice_ids: [other], findings: ['unit_not_convertible'] }),
    ];
  }
  if (mode === 'shared' || mode === 'many')
    answer.other_invoices = [{ id: other, invoice_number: 'NL-204102' }];
  if (mode === 'shared') {
    const shared = { stated_quantity: '1', other_invoice_ids: [other] };
    answer.lines = [
      comparedLine({ ...shared, unit_price_cents: '28400', findings: ['price_higher'] }),
      comparedLine({ ...shared, order_id: id, line_id: other, line_position: 2 }),
    ];
  }
  if (mode === 'suffixed') {
    const third = { order_id: '40000000-0000-4000-8000-000000000003', line_id: id, line_position: 3 };
    answer.lines = [
      comparedLine({}),
      comparedLine({ order_id: id, line_id: other, line_position: 2 }),
      comparedLine({ ...third, order_number: 'B-71 (1)' }),
    ];
  }
  if (mode === 'many') {
    answer.lines = [
      comparedLine({
        unit_price_cents: '28400',
        received_quantity: '1',
        other_invoice_ids: [other],
        findings: ['more_than_received', 'price_higher'],
      }),
      comparedLine({ order_number: 'B-72', order_id: id, line_id: other, line_position: 2 }),
    ];
  }
  return Promise.resolve(answer);
}

const states = { approve: 'approved', reject: 'rejected', dispute: 'disputed', reopen: 'to_check' } as const;
async function write(kind: keyof typeof states | 'day', input: { day?: string | null; version: number }) {
  const error = await holdWrite(kind, input);
  if (error === 'lost') throw new Error('answer lost');
  // The server answers a repeated attempt from its first result and changes nothing.
  if (error === 'replayed') return { success: true, version: input.version + 1 };
  if (!error || error === 'stale_version') {
    window.invoiceRevision = (window.invoiceRevision ?? input.version) + 1;
    if (!error) {
      if (kind === 'day') window.invoiceDay = input.day ?? null;
      else window.invoiceState = states[kind];
    }
    window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  }
  return error ? { success: false, error } : { success: true, version: input.version + 1 };
}
export function decideIncomingInvoice(input: { decision: keyof typeof states; version: number }) {
  return write(input.decision, input);
}
export function saveSkontoDay(input: { day: string | null; version: number }) {
  return write('day', input);
}
export function IncomingRecordFixture() {
  const [, refresh] = useState(0);
  useEffect(() => {
    const read = () => refresh((n) => n + 1);
    window.addEventListener(ROUTE_REFRESH_EVENT, read);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, read);
  }, []);
  const mode = window.recordMode;
  const invoice = { ...record };
  if (mode === 'photo') invoice.document = { id, name: 'Beleg.jpg', mime_type: 'image/jpeg' };
  if (mode === 'proposal' && invoice.values) {
    invoice.document = { id, name: 'Scan.pdf', mime_type: 'application/octet-stream' };
    invoice.values = {
      ...invoice.values,
      supplier_proposed: true,
      seller_name: 'Handel Nord GmbH',
      seller_tax_number: '123/456/78901',
      lines: invoice.values.lines.map((line) => ({
        ...line,
        order_number: 'AB-31',
        tax_category: 'Z',
        tax_rate_basis_points: 0,
      })),
      tax_cents: 0,
      gross_cents: 125000,
      taxes: [
        { tax_category: 'Z', tax_rate_basis_points: 0, net_cents: 100000, tax_cents: 0 },
        { tax_category: 'E', tax_rate_basis_points: 0, net_cents: 25000, tax_cents: 0 },
      ],
    };
    invoice.history = [
      event,
      { ...event, version: 2, event_type: 'reviewed', supplier_proposed: true, changed: { supplier_id: id } },
    ];
  }
  if (mode === 'filled' || mode === 'xml' || mode === 'scan')
    invoice.duplicates = [
      {
        id: other,
        state: 'approved',
        registered_at,
        supplier_name: 'Handel Nord',
        invoice_number: 'GA-5498',
        gross_cents: 148750,
        same_file: mode !== 'filled',
        same_number: false,
        same_amount: true,
      },
    ];
  const original = mode === 'xml-failed' ? 'failed' : mode === 'xml' ? record.values : null;
  if (mode === 'xml' && invoice.values) invoice.values = { ...invoice.values, supplier_id: null };
  if (mode === 'unsupported') invoice.document = { id, name: 'Beleg.xml', mime_type: 'application/xml' };
  if (mode === 'unnumbered' && invoice.values) invoice.values = { ...invoice.values, invoice_number: null };
  if (mode === 'mismatch' && invoice.values) {
    invoice.approval_refusal = 'amounts_do_not_add_up';
    invoice.values = { ...invoice.values, gross_cents: 149000 };
    invoice.reading = { rule_check: 'passed', findings: [{ kind: 'amounts', code: 'gross_total' }] };
  }
  if (mode === 'standard' && invoice.values) {
    invoice.values = {
      ...invoice.values,
      seller_name: 'Haustechnik Sonnenberg und Partner GmbH',
      supplier_name: null,
      supplier_id: null,
      skonto_until: null,
      service_start: '2026-12-10',
    };
    invoice.approval_refusal = 'supplier_missing';
    invoice.history = [event];
  }
  if (mode === 'scan' || mode === 'pdf-scan') {
    invoice.values = null;
    invoice.reading = { rule_check: 'no_data', findings: [{ kind: 'format', code: 'syntax_not_accepted' }] };
    if (mode === 'scan')
      invoice.document = { id, name: 'Wareneingang-451.xml', mime_type: 'application/xml' };
    else
      invoice.reading = { rule_check: 'no_data', findings: [{ kind: 'format', code: 'no_structured_data' }] };
    invoice.history = [{ ...event, value_source: null }];
  }
  if (mode === 'skonto' && invoice.values) {
    invoice.values = { ...invoice.values, skonto_until: window.invoiceDay ?? null };
    if (!window.invoiceDay)
      invoice.reading = { rule_check: 'passed', findings: [{ kind: 'not_kept', code: 'skonto_terms' }] };
    invoice.history = [event];
  }
  invoice.version = window.invoiceRevision ?? invoice.version;
  invoice.state = window.invoiceState ?? (mode === 'disputed' ? mode : 'to_check');
  if (mode === 'clean' || mode === 'disputed') {
    invoice.other_to_check_count = mode === 'disputed' ? 1 : 8;
    invoice.next_to_check_id = other;
  }
  if (invoice.state === 'disputed') {
    invoice.history = [
      ...invoice.history,
      {
        ...event,
        state: 'disputed',
        event_type: 'disputed',
        reason: 'Falsche Menge',
        version: invoice.version,
      },
    ];
  }
  if (!invoice.values || invoice.state === 'approved' || invoice.state === 'rejected')
    invoice.approval_refusal = 'decision_not_allowed';
  const comparison = comparisonAnswer(invoice);
  const credits = creditSnapshot(invoice);
  const entries = invoice.values ? reversalSnapshot(invoice, credits) : {};
  const snapshot = {
    record: invoice,
    original,
    ...credits,
    ...entries,
    ...(invoice.state === 'approved' && { payments: paymentAnswer(invoice) }),
    ...(comparison && { comparison }),
  } as const;
  return (
    <BannerProvider>
      <ContractPathname value={'/rechnungen/eingang/' + id}>
        <main className="h-dvh overflow-hidden bg-background">
          <Activity mode={window.invoiceHidden ? 'hidden' : 'visible'}>
            <IncomingRecord
              invoiceId={id}
              organizationId="contract-organization"
              read={mode === 'failed' ? null : mode === 'missing' ? 'missing' : snapshot}
            />
          </Activity>
        </main>
      </ContractPathname>
    </BannerProvider>
  );
}

export async function reviewIncomingInvoice(input: unknown) {
  const error = await holdWrite('review', input);
  if (error === 'replayed') return { success: true, version: 3 };
  if (error === 'supplier_invoice_duplicate')
    return {
      success: false,
      error,
      knownInvoices: [id, other].map((id, index) => ({
        id,
        invoiceNumber: 'E-' + index,
        supplierName: 'Nord',
        grossCents: 11900,
        registeredAt: registered_at,
        state: 'to_check',
      })),
    };
  if (error === 'stale_version')
    return {
      success: false,
      error,
      current: { ...record, version: 3, values: { ...record.values, invoice_number: 'Neu-3' } },
    };
  if (error) return { success: false, error };
  if (window.recordMode === 'pdf-scan') return { success: true, version: 3 };
  window.recordMode = 'clean';
  window.invoiceRevision = 3;
  window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  return { success: true, version: 3 };
}

function paymentAnswer(invoice: InvoiceRecord): Promise<SupplierPayments | null> {
  const mode = window.paymentMode;
  if (mode === 'loading')
    return new Promise((resolve) =>
      window.addEventListener('payments-failed', () => resolve(null), { once: true }),
    );
  if (mode === 'failed') return Promise.resolve(null);
  // Without a payment mode the balance follows the document that the credit fixture prepared.
  const credit = mode
    ? mode === 'credit' || mode === 'refund' || mode === 'refunded'
    : invoice.values?.kind === 'credit_note';
  if (mode && credit && invoice.values)
    invoice.values = {
      ...invoice.values,
      kind: 'credit_note',
      invoice_number: 'GS-30098',
      gross_cents: 21420,
      net_cents: 18000,
      tax_cents: 3420,
      taxes: [{ tax_category: 'S', tax_rate_basis_points: 1900, net_cents: 18000, tax_cents: 3420 }],
      lines: [],
      due_date: null,
      skonto_until: null,
    };
  const entryId = window.entryRead === 'unrelated' ? id : other;
  const paid = mode === 'paid' ? 148750 : mode === 'partial' ? 10000 : 0;
  const amount = credit ? -(invoice.values?.gross_cents ?? 0) : 148750;
  const setOffCents = mode === 'offset' ? 21420 : mode || credit ? 0 : (window.creditSetOff ?? 0);
  const balance: SupplierPayments = {
    dueDate: invoice.values?.due_date ?? null,
    daysOverdue: 0,
    agreedSkonto: credit ? null : { until: '2027-01-01', basisPoints: null, amountCents: null },
    openCents: credit ? 0 : amount - paid - setOffCents,
    creditCents: credit && mode !== 'refunded' ? -amount : 0,
    owedCents: amount,
    reducibleCents: credit ? 0 : amount,
    skontoCents: 0,
    reductionCents: 0,
    refundedCents: mode === 'refunded' ? 21420 : 0,
    paidCents: paid,
    setOffInvoiceCount: mode === 'credit' ? (window.offsetCount ?? 2) : 0,
    entries:
      paid || mode === 'refunded'
        ? [
            {
              id: entryId,
              kind: paid ? 'payment' : 'refund',
              day: '2026-12-28',
              author: 'Mara Muster',
              note: null,
              reversal:
                window.entryRead === 'reversed'
                  ? { day: '2026-12-29', author: 'Mara Muster', note: 'Falscher Betrag' }
                  : null,
              amountCents: paid || 21420,
            },
          ]
        : [],
    setOffCents,
    offsets:
      mode === 'offset' || mode === 'offset-undone'
        ? [
            {
              id: entryId,
              amount_cents: 21420,
              other_document_id: other,
              other_document_number: 'GS-30131',
              other_document_kind: 'credit_note',
              reason: null,
              reverses_id: null,
              recorded_at: registered_at,
              recorded_by_name: 'Mara Muster',
            },
          ]
        : [],
  };
  const original = balance.offsets[0];
  if (mode === 'offset-undone' && original)
    balance.offsets.unshift({ ...original, id, reverses_id: original.id, reason: 'Falsche Rechnung' });
  return Promise.resolve(withSetOff(balance));
}
