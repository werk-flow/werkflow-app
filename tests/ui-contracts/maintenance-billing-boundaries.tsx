import { useState } from 'react';
import { MaintenanceBilling, type BillingView } from '@/components/service/maintenance-billing';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { BannerProvider } from '@/components/ui/banner';
import type { MaintenanceBillingPage, MaintenanceBillingRow } from '@/lib/maintenance/billing-types';
import { holdWrite } from './held-write-boundary';

const row: MaintenanceBillingRow = {
  job_id: '47400000-0000-4000-8000-000000000040',
  job_number: 'AUF-2037-42',
  client_name: 'Hausverwaltung Lindenhof GmbH',
  site_name: 'Heizzentrale',
  visit_day: '2037-11-12',
  plans: 'WPL-2037-4 · WV-2037-9',
  equipment: 'ANL-2037-1 Gasbrennwertkessel',
  outcomes: ['complete'],
  has_report: true,
  settled: false,
  decision_id: null,
  decision_kind: null,
  sykasoft_number: null,
  billing_day: null,
  reason: null,
  decided_at: null,
  actor_name: null,
  actor_id: null,
  werkflow_invoice_number: null,
};
const invoicedRow: MaintenanceBillingRow = {
  ...row,
  settled: true,
  decision_id: '47400000-0000-4000-8000-000000000080',
  decision_kind: 'nicht_abzurechnen',
  reason: 'Im Vertrag enthalten',
  decided_at: '2037-11-12T10:00:00Z',
  actor_name: 'Erika Musterfrau',
  actor_id: '47400000-0000-4000-8000-000000000001',
  werkflow_invoice_number: 'RE-2037-42',
};
const invoiceOnlyRow: MaintenanceBillingRow = {
  ...row,
  settled: true,
  werkflow_invoice_number: 'RE-2037-42',
};
let accepted = false;
export async function recordMaintenanceBillingDecision(input: unknown) {
  const refusal = await holdWrite('billing-decision', input);
  if (refusal) return { success: false as const, error: refusal };
  accepted = true;
  return { success: true as const, decisionId: '47400000-0000-4000-8000-000000000080' };
}
export async function reverseMaintenanceBillingDecision(input: unknown) {
  return recordMaintenanceBillingDecision(input);
}
export function useRouter() {
  return { refresh: () => undefined };
}

export function MaintenanceBillingContractFixture({ invoiced = false }: { invoiced?: boolean }) {
  const [data, setData] = useState<MaintenanceBillingPage | undefined>({
    total: 1,
    openCount: invoiced ? 0 : 1,
    rows: [invoiced ? invoicedRow : row],
  });
  const [settled, setSettled] = useState(invoiced);
  const rows = useOptimisticList({ items: data?.rows ?? [], getId: (item) => item.job_id });
  const view: BillingView = {
    live: {
      data,
      isLoading: false,
      isRefreshing: false,
      isStale: false,
      error: null,
      invalidate: () => undefined,
      setData,
      refresh: async () => {
        if (accepted)
          setData({ total: invoiced ? 1 : 0, openCount: 0, rows: invoiced ? [invoiceOnlyRow] : [] });
      },
    },
    rows,
    page: 1,
    settled,
    busy: false,
    changeState: (value) => setSettled(value === 'settled'),
    changePage: () => undefined,
  };
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <MaintenanceBilling view={view} />
      </main>
    </BannerProvider>
  );
}
