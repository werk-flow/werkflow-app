import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { MaintenanceContentSkeleton } from '@/components/loading-states/maintenance-page-skeleton';
import { MaintenanceContent } from '@/components/service/maintenance-content';
import { MaintenanceVisitsSection } from '@/components/service/maintenance-page-parts';
import { ServiceReportList } from '@/components/service/service-report-list';
import { ServiceReportListSkeleton } from '@/components/service/service-report-list-skeleton';
import { PageActionUnavailable } from '@/components/shared/page-action';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { getMaintenanceCatalogs, getMaintenanceWorkspace } from '@/lib/maintenance/actions';
import { parseMaintenanceWorkspaceQuery } from '@/lib/maintenance/workspace-page';
import { getCompletedVisitPage } from '@/lib/service-reports/page-actions';
import { SERVICE_REPORT_PAGE_PARAM } from '@/lib/service-reports/types';
import { parseListPage } from '@/lib/ui/list-pagination';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function MaintenancePage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: SearchParams;
}) {
  return (
    <>
      <Suspense fallback={<MaintenanceContentSkeleton />}>
        <MaintenanceWorkspace searchParams={searchParams} />
      </Suspense>
      <MaintenanceVisitsSection>
        <Suspense fallback={<ServiceReportListSkeleton />}>
          <CompletedVisits searchParams={searchParams} />
        </Suspense>
      </MaintenanceVisitsSection>
    </>
  );
}

/** The completed visits with their Servicebericht; the workspace answers a role or session failure. */
async function CompletedVisits({ searchParams }: { searchParams: SearchParams }) {
  const value = (await searchParams)[SERVICE_REPORT_PAGE_PARAM];
  const result = await getCompletedVisitPage({
    page: parseListPage(typeof value === 'string' ? value : undefined),
  });
  if (!result.success) {
    return <RegionLoadError title="Die abgeschlossenen Wartungsbesuche konnten nicht geladen werden" />;
  }
  return <ServiceReportList initial={result.page} />;
}

async function MaintenanceWorkspace({ searchParams }: { searchParams: SearchParams }) {
  const query = parseMaintenanceWorkspaceQuery(await searchParams);
  // The dialogs' small catalogs (published templates, follow-up owners) never load again with the lists.
  const [result, catalogs] = await Promise.all([getMaintenanceWorkspace(query), getMaintenanceCatalogs()]);
  if (!result.success && result.error !== 'maintenance_load_failed') {
    if (result.error === 'not_authorized') redirect('/auftraege');
    if (result.error === 'not_authenticated') redirect('/login');
    return (
      <>
        <PageActionUnavailable />
        <RegionLoadError
          title={
            result.error === 'no_active_org'
              ? 'Es ist keine aktive Organisation ausgewählt.'
              : result.error === 'not_a_member'
                ? 'Du bist kein Mitglied der ausgewählten Organisation.'
                : 'Die Wartungsübersicht konnte nicht geladen werden.'
          }
        />
      </>
    );
  }
  // A failed catalog read leaves the lists in place: the dialog field that needs it shows the failure.
  return (
    <MaintenanceContent
      initial={result.success ? result.workspace : null}
      catalogs={catalogs.success ? catalogs.catalogs : null}
      query={query}
    />
  );
}
