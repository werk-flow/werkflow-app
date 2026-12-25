import { Suspense, use, useEffect, useState } from 'react';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { JobPreferences } from '@/components/settings/job-preferences';
import type { AuftraegeColumnId, AuftraegeColumnPreferencesValues } from '@/lib/jobs/auftraege-table-columns';
import { BannerProvider } from '@/components/ui/banner';
import { holdWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

declare global {
  interface Window {
    uiContractMaintenanceRefresh: (days: number | null) => void;
    uiContractColumnsRefresh: (columns: AuftraegeColumnId[] | null) => void;
    /** Answers the route refresh a retry started; until then its transition runs. */
    uiContractAnswerRefresh: () => void;
  }
}

export async function updateMaintenanceLookahead(input: { organizationId: string; days: number }) {
  const refusal = await holdWrite('maintenance-lookahead', input);
  return refusal ? { success: false as const, error: refusal } : { success: true as const, days: input.days };
}

export async function saveAuftraegeColumnPreferences(input: AuftraegeColumnPreferencesValues) {
  const refusal = await holdWrite('column-preferences', input);
  return refusal
    ? { success: false as const, error: refusal }
    : { success: true as const, visibleColumns: input.visibleColumns };
}

export function useRealtimeRouterRefresh() {
  return () => undefined;
}

const ORGANIZATION = '20000000-0000-4000-8000-00000000000a';
const ORGANIZATION_NAME = 'Haustechnik Sonnenberg GmbH';

/** Holds the refresh's transition, as the router does until the route is there. */
function HeldRefresh({ answer }: { answer: Promise<void> | null }) {
  if (answer) use(answer);
  return null;
}

/** Einstellungen → Aufträge & Projekte of an admin, whose two reads the spec answers again or fails with null. */
export function MaintenanceSettingsContractFixture() {
  const [days, setDays] = useState<number | null>(14);
  const [columns, setColumns] = useState<AuftraegeColumnId[] | null>(['nr', 'bezeichnung']);
  const [refresh, setRefresh] = useState<Promise<void> | null>(null);
  useEffect(() => {
    window.uiContractMaintenanceRefresh = setDays;
    window.uiContractColumnsRefresh = setColumns;
    const hold = () => setRefresh(new Promise((resolve) => (window.uiContractAnswerRefresh = resolve)));
    window.addEventListener(ROUTE_REFRESH_EVENT, hold);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, hold);
  }, []);
  return (
    <BannerProvider>
      <OrganizationProvider
        initialMemberships={[
          {
            orgId: ORGANIZATION,
            name: ORGANIZATION_NAME,
            uniqueCode: ORGANIZATION,
            role: 'admin',
            joinedAt: '2026-09-01T00:00:00Z',
          },
        ]}
        initialActiveOrgId={ORGANIZATION}
        initialActiveOrgCookieNeedsSync={false}
      >
        <main>
          <Suspense>
            <HeldRefresh answer={refresh} />
          </Suspense>
          <JobPreferences
            organizationId={ORGANIZATION}
            organizationName={ORGANIZATION_NAME}
            // The server sends a new array with every refresh.
            columns={columns && [...columns]}
            lookahead={{ days }}
          />
        </main>
      </OrganizationProvider>
    </BannerProvider>
  );
}
