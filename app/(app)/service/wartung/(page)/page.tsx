import { cache, Suspense } from 'react';
import { redirect } from 'next/navigation';

import { MaintenanceContentSkeleton } from '@/components/loading-states/maintenance-page-skeleton';
import { MaintenanceContent } from '@/components/service/maintenance-content';
import { MaintenanceCreateButtons } from '@/components/service/maintenance-create';
import {
  MaintenanceHeader,
  MaintenanceHeaderButtons,
  MaintenanceVisitsSection,
} from '@/components/service/maintenance-page-parts';
import { ServiceReportList } from '@/components/service/service-report-list';
import { ServiceReportListSkeleton } from '@/components/service/service-report-list-skeleton';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { getMaintenanceCatalogs, getMaintenanceWorkspace } from '@/lib/maintenance/actions';
import { parseMaintenanceWorkspaceQuery } from '@/lib/maintenance/workspace-page';
import { getCompletedVisitPage } from '@/lib/service-reports/page-actions';
import { SERVICE_REPORT_PAGE_PARAM } from '@/lib/service-reports/types';
import { parseListPage } from '@/lib/ui/list-pagination';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// One request-scoped read shared by the toolbar actions and the workspace, so
// the static toolbar paints before the data and the workspace still loads
// once. The cache keys on the query's primitive values.
const loadMaintenanceWorkspace = cache(
  (search: string, overdueOnly: boolean, duePage: number, planPage: number, coveragePage: number) =>
    getMaintenanceWorkspace({ search, overdueOnly, duePage, planPage, coveragePage }),
);

// The dialogs' small catalogs (published templates, follow-up owners), read
// once per request and never by the live refresh of the lists.
const loadMaintenanceCatalogs = cache(() => getMaintenanceCatalogs());

async function readWorkspace(searchParams: SearchParams) {
  const query = parseMaintenanceWorkspaceQuery(await searchParams);
  const result = await loadMaintenanceWorkspace(
    query.search,
    query.overdueOnly,
    query.duePage,
    query.planPage,
    query.coveragePage,
  );
  return { query, result };
}

export default function MaintenancePage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: SearchParams;
}) {
  return (
    <div className="space-y-6">
      <MaintenanceHeader
        actions={
          <Suspense fallback={<MaintenanceHeaderButtons />}>
            <MaintenanceActions searchParams={searchParams} />
          </Suspense>
        }
      />
      <Suspense fallback={<MaintenanceContentSkeleton />}>
        <MaintenanceWorkspace searchParams={searchParams} />
      </Suspense>
      <MaintenanceVisitsSection>
        <Suspense fallback={<ServiceReportListSkeleton />}>
          <CompletedVisits searchParams={searchParams} />
        </Suspense>
      </MaintenanceVisitsSection>
    </div>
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

async function MaintenanceActions({ searchParams }: { searchParams: SearchParams }) {
  const [{ result }, catalogs] = await Promise.all([readWorkspace(searchParams), loadMaintenanceCatalogs()]);
  // The workspace shows its own failure; a failed catalog shows in the field that needs it.
  if (!result.success) return null;
  return <MaintenanceCreateButtons templates={catalogs.success ? catalogs.catalogs.templates : null} />;
}

async function MaintenanceWorkspace({ searchParams }: { searchParams: SearchParams }) {
  const [{ query, result }, catalogs] = await Promise.all([
    readWorkspace(searchParams),
    loadMaintenanceCatalogs(),
  ]);
  if (!result.success && result.error !== 'maintenance_load_failed') {
    if (result.error === 'not_authorized') redirect('/auftraege');
    if (result.error === 'not_authenticated') redirect('/login');
    return (
      <RegionLoadError
        title={
          result.error === 'no_active_org'
            ? 'Es ist keine aktive Organisation ausgewählt.'
            : result.error === 'not_a_member'
              ? 'Du bist kein Mitglied der ausgewählten Organisation.'
              : 'Die Wartungsübersicht konnte nicht geladen werden.'
        }
      />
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
