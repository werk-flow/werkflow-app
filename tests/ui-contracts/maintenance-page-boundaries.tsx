import { useEffect, useReducer } from 'react';

import ServiceListsLayout from '@/app/(app)/service/(lists)/layout';
import {
  MaintenanceContentSkeleton,
  MaintenanceSwitchSkeleton,
} from '@/components/loading-states/maintenance-page-skeleton';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { MaintenanceContent } from '@/components/service/maintenance-content';
import { BannerProvider } from '@/components/ui/banner';
import type { MaintenanceWorkspace } from '@/lib/maintenance/types';
import { parseMaintenanceWorkspaceQuery } from '@/lib/maintenance/workspace-page';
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
      loading: 'route' | 'switch' | false;
    };
  }
}
window.maintenancePageContract = { failing: false, loading: false };

function workspace(input: Record<string, string>): MaintenanceWorkspace {
  const { search, overdueOnly, duePage, planPage, coveragePage } = parseMaintenanceWorkspaceQuery(input);
  const page = <Row,>(rows: Row[], number: number) =>
    rows.slice((number - 1) * LIST_PAGE_SIZE, number * LIST_PAGE_SIZE);
  const found = <Row extends { clientName: string }>(rows: Row[]) =>
    rows.filter((row) => row.clientName.includes(search));
  const due = found(DUE);
  const shownDue = due.filter((item) => !overdueOnly || item.overdue);
  const plans = found(PLANS);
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
    currentActorId: '47400000-0000-4000-8000-000000000001',
  };
}

/** The page's own read for the committed address. A route refresh runs it again. */
export function MaintenancePageContractFixture() {
  const input = Object.fromEntries(useSearchParams());
  const [, readAgain] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    window.addEventListener(ROUTE_REFRESH_EVENT, readAgain);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, readAgain);
  }, []);
  const { failing, loading } = window.maintenancePageContract;
  return (
    <ContractPathname.Provider value="/service/wartung">
      <RealtimeProvider>
        <BannerProvider>
          <main className="h-dvh">
            {loading === 'switch' ? (
              <MaintenanceSwitchSkeleton />
            ) : (
              <ServiceListsLayout>
                {loading ? (
                  <MaintenanceContentSkeleton />
                ) : (
                  <MaintenanceContent
                    initial={failing ? null : workspace(input)}
                    catalogs={{ templates: [], followUpOwners: [] }}
                    query={parseMaintenanceWorkspaceQuery(input)}
                  />
                )}
              </ServiceListsLayout>
            )}
          </main>
        </BannerProvider>
      </RealtimeProvider>
    </ContractPathname.Provider>
  );
}

answerReads({
  'maintenance-workspace': async () =>
    window.maintenancePageContract.failing
      ? { success: false, error: 'maintenance_load_failed' }
      : {
          success: true,
          workspace: workspace(Object.fromEntries(new URLSearchParams(window.location.search))),
        },
});
