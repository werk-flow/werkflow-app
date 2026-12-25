import { useState, useSyncExternalStore } from 'react';
import { MaintenanceBilling, MaintenanceOfficeBoundary } from '@/components/service/maintenance-billing';
import {
  MaintenanceTabsShell,
  MaintenanceWorkspaceFailure,
  type MaintenanceTab,
} from '@/components/service/maintenance-tabs-shell';
import { useMaintenanceBilling } from '@/components/service/use-maintenance-billing';
import { Button } from '@/components/ui/button';
import type { OrgRole } from '@/lib/roles';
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
let readError: string | null = null;
let role: OrgRole = 'buero';
const roleListeners = new Set<() => void>();
declare global {
  interface Window {
    maintenanceBillingAccess: {
      failRead: (error: string | null) => void;
      setRole: (next: OrgRole) => void;
      read: (includeRows: boolean) => ReturnType<typeof readMaintenanceBillingContract>;
    };
  }
}
window.maintenanceBillingAccess = {
  read: readMaintenanceBillingContract,
  failRead: (error) => {
    readError = error;
  },
  setRole: (next) => {
    role = next;
    for (const listener of roleListeners) listener();
  },
};
function subscribeRole(listener: () => void) {
  roleListeners.add(listener);
  return () => {
    roleListeners.delete(listener);
  };
}
export function useOrganization() {
  const currentRole = useSyncExternalStore(subscribeRole, () => role);
  return {
    activeOrgId: row.job_id,
    activeOrg: { orgId: row.job_id, role: currentRole },
    refreshMemberships: async () => undefined,
  };
}
export function useSearchParams() {
  return new URLSearchParams({
    billingState: window.uiContractFixture === 'maintenance-billing' ? 'open' : 'settled',
  });
}
function readMaintenanceBillingContract(includeRows: boolean) {
  if (readError) return { success: false as const, error: readError };
  const invoiced = window.uiContractFixture !== 'maintenance-billing';
  const page: MaintenanceBillingPage = {
    total: accepted && !invoiced ? 0 : 1,
    openCount: invoiced || accepted ? 0 : 1,
    rows: includeRows ? (accepted ? (invoiced ? [invoiceOnlyRow] : []) : [invoiced ? invoicedRow : row]) : [],
  };
  return { success: true as const, page };
}
export async function recordMaintenanceBillingDecision(input: unknown) {
  const refusal = await holdWrite('billing-decision', input);
  if (refusal === 'untyped_refusal') throw new Error('Forbidden');
  // The database wrote the decision, and only its answer is lost.
  if (refusal === 'lost_answer') {
    accepted = true;
    throw new Error('The answer was lost.');
  }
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

function BillingReaderFixture() {
  const [tab, setTab] = useState<MaintenanceTab>('due');
  const failedWorkspace = window.uiContractFixture === 'maintenance-billing-workspace-error';
  const view = useMaintenanceBilling('', !failedWorkspace || tab === 'billing', {
    busy: false,
    navigate: () => undefined,
  });
  if (failedWorkspace)
    return (
      <MaintenanceTabsShell
        tab={tab}
        onTabChange={setTab}
        totals={null}
        billing={view}
        onClearSearch={() => undefined}
      >
        <MaintenanceWorkspaceFailure />
      </MaintenanceTabsShell>
    );
  return (
    <>
      <Button onClick={() => void view.live.refresh()}>Abrechnung aktualisieren</Button>
      <MaintenanceBilling view={view} onClearSearch={() => undefined} />
    </>
  );
}
export function MaintenanceBillingContractFixture() {
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <MaintenanceOfficeBoundary>
          <BillingReaderFixture />
        </MaintenanceOfficeBoundary>
      </main>
    </BannerProvider>
  );
}
