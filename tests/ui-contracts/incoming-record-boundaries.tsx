import { holdWrite } from './held-write-boundary';
import { useEffect, useState } from 'react';
import { IncomingRecord } from '@/components/rechnungen/incoming/record';
import { IncomingRecordSkeleton } from '@/components/rechnungen/incoming/record-skeleton';
import { BannerProvider } from '@/components/ui/banner';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { ContractPathname } from './service-boundaries';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

declare global {
  interface Window {
    recordMode:
      | 'filled'
      | 'scan'
      | 'failed'
      | 'loading'
      | 'missing'
      | 'expired'
      | 'waiting'
      | 'photo'
      | 'unsupported'
      | 'clean'
      | 'proposal'
      | 'mismatch'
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
  if (mode === 'clean') invoice.version = 3;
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
  return (
    <BannerProvider>
      <ContractPathname value={'/rechnungen/eingang/' + id}>
        <main className="h-dvh overflow-hidden bg-background">
          {mode === 'loading' ? (
            <IncomingRecordSkeleton />
          ) : (
            <IncomingRecord
              invoiceId={id}
              organizationId="contract-organization"
              read={mode === 'failed' ? null : mode === 'missing' ? 'missing' : { record: invoice, original }}
            />
          )}
        </main>
      </ContractPathname>
    </BannerProvider>
  );
}

export async function reviewIncomingInvoice(input: unknown) {
  const error = await holdWrite('review', input);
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
  window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  return { success: true, version: 3 };
}
