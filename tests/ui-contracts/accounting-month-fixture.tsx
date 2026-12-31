import { useEffect, useState } from 'react';
import { MonthRecord } from '@/components/rechnungen/month-record';
import { MonthPageSkeleton } from '@/components/rechnungen/month-skeleton';
import { parseMonthPreview } from '@/lib/accounting/month-preview';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

const longName = 'Wohnungsbaugenossenschaft Neuhausen und Umgebung eG';
function exampleMonth(blocked: boolean) {
  const deposit = { purpose: 'deposit', tax_category: 'S', tax_rate_basis_points: 700 };
  const documents = Array.from({ length: 21 }, (_, i) => {
    const id = `98760000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
    const missing = blocked && i < 2;
    const account = blocked && i === 3;
    const amount = i === 0 ? 142800 : i === 1 ? 64260 : i === 20 ? 119000 : i === 2 ? 536580 : 240000;
    const booking = {
      ...deposit,
      purpose: i === 3 ? 'deposit' : 'revenue',
      contra_account_number: account ? null : '8400',
      tax_key: null,
      side: i === 20 ? 'credit' : 'debit',
      amount_cents: amount,
      problems: missing ? ['partner_account_missing'] : account ? ['account_missing'] : [],
    };
    return {
      source_id: id,
      invoice_id: id,
      kind: 'customer_invoice',
      invoice_kind: i === 3 ? 'anzahlungsrechnung' : 'rechnung',
      is_reversal: i === 20,
      document_date: `2026-11-${String(27 - i).padStart(2, '0')}`,
      document_number: 'RE-2026-0' + (133 - i),
      partner: {
        client_id: id,
        supplier_id: null,
        name: ['Bäckerei Möhring', 'Familie Cramer', longName][i] ?? 'Bauverein Musterstadt',
        account_number: missing ? null : String(10005 + i),
      },
      sum_cents: i === 20 ? -amount : amount,
      bookings:
        i === 5 || i === 6
          ? [
              { ...booking, amount_cents: 120000 },
              {
                ...booking,
                amount_cents: 120000,
                tax_rate_basis_points: 1900,
                contra_account_number: '8300',
              },
            ]
          : [booking],
    };
  });
  const cause = (reason: string, from: number, to: number) => {
    const affected = documents.slice(from, to);
    return { reason, documents: affected, partners: affected.map((d) => d.partner) };
  };
  const debit = documents.reduce((n, d) => n + Math.max(0, d.sum_cents), 0);
  return parseMonthPreview({
    period_from: '2026-11-01',
    period_to: '2026-11-30',
    covered_kinds: ['customer_invoice'],
    changes: null,
    replaces_export_id: null,
    documents,
    document_count: 21,
    sum_cents: debit - 119000,
    fingerprint: 'ab'.repeat(32),
    totals: {
      customer_invoice: {
        bookings: 23,
        documents: 21,
        debit_cents: debit,
        credit_cents: 119000,
        open_change_cents: debit - 119000,
      },
    },
    findings: blocked
      ? [
          cause('partner_account_missing', 0, 2),
          { ...cause('account_missing', 3, 4), ...deposit },
          {
            ...cause('partner_name_not_allowed', 2, 3),
            length: longName.length,
            max_length: 50,
            characters: [],
            value: longName,
          },
        ]
      : [],
  });
}
declare global {
  interface Window {
    monthView: 'findings' | 'ready' | 'loading' | 'empty' | 'failed' | 'unsupported';
  }
}
export function AccountingMonthFixture() {
  const [view, setView] = useState(window.monthView);
  useEffect(() => {
    const refresh = () => setView(window.monthView);
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  if (view === 'loading') return <MonthPageSkeleton title="November 2026" />;
  const result =
    view === 'failed'
      ? null
      : view === 'empty' || view === 'unsupported'
        ? view
        : exampleMonth(view === 'findings');
  return <MonthRecord month="2026-11" result={result} />;
}
