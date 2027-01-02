import { useEffect, useReducer } from 'react';

import ServiceListsLayout from '@/app/(app)/service/(lists)/layout';
import {
  MaintenanceContentSkeleton,
  MaintenancePageSkeleton,
} from '@/components/loading-states/maintenance-page-skeleton';
import { MaintenanceSwitchSkeleton } from '@/components/loading-states/maintenance-switch-skeleton';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { MaintenanceContent } from '@/components/service/maintenance-content';
import { MaintenanceVisitsSection } from '@/components/service/maintenance-page-parts';
import { ServiceReportList } from '@/components/service/service-report-list';
import { BannerProvider } from '@/components/ui/banner';
import type { MaintenanceWorkspace } from '@/lib/maintenance/types';
import { parseMaintenanceWorkspaceQuery } from '@/lib/maintenance/workspace-page';
import type { CompletedVisitPage } from '@/lib/service-reports/types';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { answerReads } from './background-read-boundaries';
import { useSearchParams } from './list-navigation-service-boundaries';
import { COVERAGES, DUE, PLANS } from './maintenance-lists-boundaries';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { ContractPathname } from './service-boundaries';

// The Wartung page on its real layout, navigation, live reads and dialogs. The spec commits each address
// and answers the billing read.

declare global {
  interface Window {
    maintenancePageContract: {
      /** Whether the workspace read fails, the page's own included. */
      failing: boolean;
      /** The lists alone, the whole page, or the page of an organization switch. */
      loading: 'route' | 'page' | 'switch' | false;
      /** Whether the reads of the open page, its route's included, are refused for lack of access. */
      refused: boolean;
      /** Whether the completed visits stand below the lists, as on the page itself. */
      visits: boolean;
    };
  }
}
window.maintenancePageContract = { failing: false, loading: false, refused: false, visits: false };

const ACTOR_ID = '47400000-0000-4000-8000-000000000001';

function workspace(input: Record<string, string>): MaintenanceWorkspace {
  const { search, overdueOnly, duePage, planPage, coveragePage } = parseMaintenanceWorkspaceQuery(input);
  const page = <Row,>(rows: Row[], number: number) =>
    rows.slice((number - 1) * LIST_PAGE_SIZE, number * LIST_PAGE_SIZE);
  const found = <Row extends { clientName: string }>(rows: Row[]) =>
    rows.filter((row) => row.clientName.includes(search));
  const due = found(DUE);
  const shownDue = due.filter((item) => !overdueOnly || item.overdue);
  const plans = PLANS.filter((row) => row.planNumber.includes(search) || row.clientName.includes(search)).map(
    (row) =>
      row.status === 'terminated' ? { ...row, openDueCount: 0, archivedAt: '2037-01-03T10:00:00Z' } : row,
  );
  const coverages = found(COVERAGES);
  return {
    plans: page(plans, planPage),
    dueWork: page(shownDue, duePage),
    coverages: page(coverages, coveragePage),
    totals: {
      plans: { total: plans.length, hasAny: true },
      coverages: { total: coverages.length, hasAny: true },
      due: { total: shownDue.length, hasAny: true, overdue: due.filter((item) => item.overdue).length },
    },
    currentActorId: ACTOR_ID,
  };
}

const VISITS: CompletedVisitPage = {
  items: [
    {
      dueWorkId: '47400000-0000-4000-8000-000000000060',
      completedOn: '2037-10-08',
      outcome: 'complete',
      jobNumber: 'AUF-2037-10017',
      planNumber: 'WPL-2037-1017',
      clientName: 'Bäckerei Sonnental GmbH',
      siteName: 'Backstube',
      equipmentNames: ['Lüftungsanlage Backstube'],
      latestReport: {
        id: '47400000-0000-4000-8000-000000000061',
        documentId: '47400000-0000-4000-8000-000000000062',
        reportNumber: 1,
        createdAt: '2037-10-08T12:00:00Z',
      },
    },
  ],
  total: 1,
  page: 1,
  pageSize: LIST_PAGE_SIZE,
};

/** The page's own read for the committed address. A route refresh runs it again. */
export function MaintenancePageContractFixture() {
  const input = Object.fromEntries(useSearchParams());
  const [, readAgain] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const refresh = () => {
      // Without access the page's read redirects: the open page gets no new rows while it still shows.
      if (!window.maintenancePageContract.refused) readAgain();
    };
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  const { failing, loading, visits } = window.maintenancePageContract;
  return (
    <ContractPathname.Provider value="/service/wartung">
      <RealtimeProvider>
        <BannerProvider>
          <main className="h-dvh">
            {loading === 'switch' ? (
              <MaintenanceSwitchSkeleton />
            ) : (
              <ServiceListsLayout>
                {loading === 'page' ? (
                  <MaintenancePageSkeleton />
                ) : loading ? (
                  <MaintenanceContentSkeleton />
                ) : (
                  <MaintenanceContent
                    initial={failing ? null : workspace(input)}
                    catalogs={{
                      templates: [],
                      followUpOwners: [{ userId: ACTOR_ID, name: 'Erika Musterfrau' }],
                    }}
                    query={parseMaintenanceWorkspaceQuery(input)}
                  />
                )}
                {visits && (
                  <MaintenanceVisitsSection>
                    <ServiceReportList initial={VISITS} />
                  </MaintenanceVisitsSection>
                )}
              </ServiceListsLayout>
            )}
          </main>
        </BannerProvider>
      </RealtimeProvider>
    </ContractPathname.Provider>
  );
}

/** Why the open page's next live read brings nothing; null while it answers. */
function liveReadFailure(failed: string): string | null {
  const { failing, refused } = window.maintenancePageContract;
  if (refused) return 'not_authorized';
  return failing ? failed : null;
}

answerReads({
  'maintenance-workspace': async () => {
    const error = liveReadFailure('maintenance_load_failed');
    if (error) return { success: false, error };
    const input = Object.fromEntries(new URLSearchParams(window.location.search));
    return { success: true, workspace: workspace(input) };
  },
  'completed-maintenance-visits': async () => {
    const error = liveReadFailure('load_failed');
    return error ? { success: false, error } : { success: true, page: VISITS };
  },
});
