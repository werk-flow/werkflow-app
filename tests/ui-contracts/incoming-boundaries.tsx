import { useState, useEffect } from 'react';
import { IncomingContent } from '@/components/rechnungen/incoming-content';
import { IncomingPageSkeleton } from '@/components/rechnungen/incoming-page-skeleton';
import { BannerProvider } from '@/components/ui/banner';
import { incomingQuery, incomingStates } from '@/lib/incoming-invoices/list';
import type { IncomingPage } from '@/lib/incoming-invoices/page-read';
import { ContractPathname } from './service-boundaries';
import { useSearchParams } from './list-navigation-service-boundaries';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

type Row = IncomingPage['rows'][number];
function invoice(
  supplier_name: string | null,
  invoice_number: string | null,
  due_date: string | null,
  extra: Partial<Row> = {},
): Row {
  return {
    id: crypto.randomUUID(),
    supplier_name,
    invoice_number,
    due_date,
    seller_name: null,
    document_name: 'Scan-24.pdf',
    kind: 'invoice',
    state: 'to_check',
    gross_cents: 64260,
    skonto_missing: false,
    skonto_until: null,
    deadline: due_date,
    duplicates: [],
    ...extra,
  };
}
const rows = [
  invoice(null, null, null, { kind: null, gross_cents: null }),
  invoice('Haustechnik Morgenrot', 'M-144', '2026-12-24', { skonto_missing: true }),
  invoice('Elektro Finkenau', 'F-110', '2026-12-26', { skonto_missing: true }),
  invoice('Rohrhandel Windhagen', 'W-720', '2027-01-15', {
    deadline: '2026-12-26',
    skonto_until: '2026-12-26',
    gross_cents: 172600,
  }),
  invoice('Baustoffe am Kai', 'K-186', '2027-01-08', { skonto_until: '2026-12-25' }),
  invoice('Gerüstbau Kiefer', 'G-241', '2027-01-10', { duplicates: [{ invoice_number: 'G-240' }] }),
  invoice('Klimabau Süd', 'GS-263', null, { kind: 'credit_note', gross_cents: 21420 }),
];
const discount = { deadline: '2026-12-30', skonto_until: '2026-12-30' };
const all = [
  ...incomingStates.map((state) =>
    invoice('Handel Nord', state, '2026-12-24', { state, skonto_missing: state === 'to_check' }),
  ),
  invoice('Handel Süd', 'A-1', '2027-01-15', { state: 'approved', ...discount }),
  invoice('Handel Süd', 'R-1', '2027-01-15', { state: 'rejected', ...discount }),
  invoice('Handel Süd', 'A-2', '2027-01-16', { state: 'approved', skonto_missing: true }),
  invoice('Handel Süd', 'R-2', '2027-01-16', { state: 'rejected', skonto_missing: true }),
];
declare global {
  interface Window {
    incomingMode: 'filled' | 'empty' | 'done' | 'disputed' | 'failed' | 'loading';
  }
}
export function IncomingFixture() {
  const query = incomingQuery(Object.fromEntries(useSearchParams()));
  const [, refresh] = useState(0);
  useEffect(() => {
    const read = () => refresh((n) => n + 1);
    window.addEventListener(ROUTE_REFRESH_EVENT, read);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, read);
  }, []);
  const mode = window.incomingMode ?? 'filled';
  const shown = mode !== 'filled' || query.search ? [] : query.status === 'all' ? all : rows;
  const page = {
    today: '2026-12-26',
    total: shown.length,
    page: 1,
    has_any: mode !== 'empty',
    to_check_count: mode === 'filled' ? rows.length : 0,
    credit_expected_count: 2,
    disputed_count: mode === 'done' || mode === 'empty' ? 0 : 1,
    rows: shown,
  };
  return (
    <BannerProvider>
      <ContractPathname value="/rechnungen/eingang">
        <main className="h-dvh overflow-hidden bg-background">
          {mode === 'loading' ? (
            <IncomingPageSkeleton />
          ) : (
            <IncomingContent
              organizationId="contract-organization"
              query={query}
              page={mode === 'failed' ? null : page}
            />
          )}
        </main>
      </ContractPathname>
    </BannerProvider>
  );
}
