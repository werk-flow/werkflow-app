'use client';

import { useSearchParams } from 'next/navigation';
import { useState, type ComponentProps, type ReactElement } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import { ListPagePager } from '@/components/shared/list-page';
import { pagePastTheEnd } from '@/components/shared/list-pagination';
import { useRowPreview } from '@/components/shared/list-preview';
import { PageActionUnavailable, usePageAction, usePageActionLoader } from '@/components/shared/page-action';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useLiveView } from '@/hooks/use-live-view';
import { useCreateAttemptKeys } from '@/hooks/use-payload-attempt-key';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { readInBackground } from '@/lib/data/background-read-client';
import { isMaintenanceAccessRefusal } from '@/lib/maintenance/billing-types';
import type { MaintenanceCatalogs, MaintenanceWorkspace } from '@/lib/maintenance/types';
import {
  MAINTENANCE_DUE_FILTER_PARAM,
  MAINTENANCE_OVERDUE_FILTER_VALUE,
  MAINTENANCE_PAGE_PARAMS,
  type MaintenanceWorkspaceQuery,
} from '@/lib/maintenance/workspace-page';
import { MEMBER_ACCESS_TABLES } from '@/lib/realtime/tables';
import { lastListPage } from '@/lib/ui/list-pagination';
import { MaintenanceBilling, MaintenanceOfficeBoundary } from './maintenance-billing';
import { billingFilter, dueFilter } from './maintenance-filters';
import { MaintenanceContentFrame, maintenanceFigures, type MaintenanceTab } from './maintenance-list-frame';
import { MaintenancePlanDialog } from './maintenance-plan-dialog';
import { MaintenancePreview, maintenancePreviewRows } from './maintenance-preview';
import { MaintenanceResults } from './maintenance-results';
import { ServiceListCount } from './service-list-frame';
import { useMaintenanceBilling } from './use-maintenance-billing';
import { maintenanceSubmissions } from './use-maintenance-pending-creates';
import { useCommittedPage } from './use-service-list';

const PAGE_PARAMS = { ...MAINTENANCE_PAGE_PARAMS, billing: 'billingPage' };
const FIRST_PAGES = Object.fromEntries(Object.values(PAGE_PARAMS).map((param) => [param, null]));

/** What the pager and the count call the rows of each tab. */
const TAB_WORDS: Record<MaintenanceTab, { pager: string; one: string; many: string }> = {
  due: { pager: 'Fälligkeiten', one: 'Fälligkeit', many: 'Fälligkeiten' },
  plans: { pager: 'Wartungspläne', one: 'Plan', many: 'Pläne' },
  coverages: { pager: 'Wartungsverträge', one: 'Vertrag', many: 'Verträge' },
  billing: { pager: 'Abzurechnende Wartungen', one: 'Wartungsbesuch', many: 'Wartungsbesuche' },
};

// The plan dialog comes with this page, so the header's button has nothing to wait for.
const DIALOG_READY = () => undefined;

/** The search and the filters while their read is under way; the URL owns them afterwards. */
type Edit = { search: string; overdueOnly: boolean; settled: boolean };

type ContentProps = {
  initial: MaintenanceWorkspace | null;
  /** Null: the catalog read failed; the dialog fields that need it show the failure. */
  catalogs: MaintenanceCatalogs | null;
  query: MaintenanceWorkspaceQuery;
};

export function MaintenanceContent({ initial, catalogs, query }: ContentProps): ReactElement {
  // The page reads who can take over a follow-up, outside the lists' live view.
  useRealtimeRouterRefresh({ tables: MEMBER_ACCESS_TABLES });
  return (
    <MaintenanceOfficeBoundary>
      <MaintenanceOfficeContent initial={initial} catalogs={catalogs} query={query} />
    </MaintenanceOfficeBoundary>
  );
}

/** The tab, and what the URL says about the search, the filters and the page of each list. */
function useMaintenanceView(query: MaintenanceWorkspaceQuery) {
  const { busy, navigate } = useListNavigation();
  const params = useSearchParams();
  const [tab, setTab] = useState<MaintenanceTab>(params.get('tab') === 'plans' ? 'plans' : 'due');
  const [edit, setEdit] = useState<Edit | null>(null);
  const billing = useMaintenanceBilling(query.search, tab === 'billing', edit?.settled);
  if (!busy && edit) setEdit(null);
  const shown: Edit = edit ?? {
    search: query.search,
    overdueOnly: query.overdueOnly,
    settled: billing.settled,
  };
  const page = {
    due: query.duePage,
    plans: query.planPage,
    coverages: query.coveragePage,
    billing: billing.page,
  }[tab];

  function changeSearch(search: string): void {
    setEdit({ ...shown, search });
    navigate({ q: search, ...FIRST_PAGES }, 250);
  }
  function changeOverdueOnly(overdueOnly: boolean): void {
    setEdit({ ...shown, overdueOnly });
    navigate({
      [MAINTENANCE_DUE_FILTER_PARAM]: overdueOnly ? MAINTENANCE_OVERDUE_FILTER_VALUE : null,
      [PAGE_PARAMS.due]: null,
    });
  }
  function changeSettled(settled: boolean): void {
    setEdit({ ...shown, settled });
    navigate({ billingState: settled ? 'settled' : null, [PAGE_PARAMS.billing]: null });
  }
  return {
    busy,
    tab,
    setTab,
    billing,
    shown,
    page,
    changeSearch,
    changeOverdueOnly,
    changeSettled,
    openPage: (next: number) => navigate({ [PAGE_PARAMS[tab]]: next }),
    /** A figure shows exactly the rows it counts; the search stays. */
    openFigure(next: MaintenanceTab): void {
      setTab(next);
      if (next === 'due' && !shown.overdueOnly) changeOverdueOnly(true);
      if (next === 'billing' && shown.settled) changeSettled(false);
    },
    clearSearch(): void {
      setEdit({ ...shown, search: '' });
      navigate({ q: null, ...FIRST_PAGES });
    },
    clearDueFilters(): void {
      setEdit({ ...shown, search: '', overdueOnly: false });
      navigate({ q: null, [MAINTENANCE_DUE_FILTER_PARAM]: null, ...FIRST_PAGES });
    },
  };
}

type MaintenanceView = ReturnType<typeof useMaintenanceView>;

/** The numbers of the last read that succeeded. Null after a failed one: only the rows say they are stale. */
type Totals = MaintenanceWorkspace['totals'] | null;

/** How many rows the chosen tab has in all. */
function TabTotal({ view: { tab, billing }, totals }: { view: MaintenanceView; totals: Totals }) {
  const total =
    tab === 'billing' ? (billing.live.isStale ? undefined : billing.live.data?.total) : totals?.[tab].total;
  return <ServiceListCount total={total} noun={total === 1 ? TAB_WORDS[tab].one : TAB_WORDS[tab].many} />;
}

/** Only two tabs have a filter. Without any due work, or without access, there is nothing to filter. */
function tabFilter(
  { tab, shown, billing, ...view }: MaintenanceView,
  workspace: MaintenanceWorkspace | null,
  totals: Totals,
) {
  if (tab === 'due' && workspace?.totals.due.hasAny)
    return dueFilter(shown.overdueOnly, totals?.due.overdue, view.changeOverdueOnly);
  if (tab === 'billing' && billing.live.data !== null)
    return billingFilter(shown.settled, billing.openCount ?? undefined, view.changeSettled);
  return null;
}

function tabCounts({ billing }: MaintenanceView, totals: Totals) {
  return {
    ...(totals && {
      due: totals.due.total,
      plans: totals.plans.total,
      coverages: totals.coverages.total,
    }),
    ...(typeof billing.openCount === 'number' && { billing: billing.openCount }),
  };
}

type WorkspaceProps = Pick<
  ComponentProps<typeof MaintenanceResults>,
  'workspace' | 'catalogs' | 'query' | 'preview' | 'stale' | 'pastEnd' | 'followUpAttempt' | 'onCreatePlan'
> & {
  view: MaintenanceView;
  onCommit: (workspace: MaintenanceWorkspace | null) => void;
  onRefused: () => void;
};

/** The three lists of one committed query, and their live read outside the dialogs' Server Action queue. */
function MaintenanceWorkspaceView({
  view,
  workspace,
  query,
  onCommit,
  onRefused,
  ...props
}: WorkspaceProps): ReactElement {
  const { activeOrgId } = useOrganization();
  const live = useLiveView({
    tables: ['maintenance_coverages', 'maintenance_plans', 'maintenance_due_work'],
    initialData: workspace,
    read: async ({ signal }) => {
      if (!activeOrgId) return { ok: false as const, onCommit: () => onCommit(null) };
      const result = await readInBackground(
        'maintenance-workspace',
        { ...query, organizationId: activeOrgId },
        signal,
      );
      if (result.success)
        return { ok: true as const, data: result.workspace, onCommit: () => onCommit(result.workspace) };
      const refused = isMaintenanceAccessRefusal(result.error);
      return {
        ok: false as const,
        error: result.error,
        onCommit: refused ? onRefused : () => onCommit(null),
      };
    },
  });
  return (
    <MaintenanceResults
      workspace={workspace}
      live={live}
      catalogs={props.catalogs}
      query={query}
      tab={view.tab}
      preview={props.preview}
      stale={props.stale || live.isStale}
      switching={view.tab === 'due' && view.shown.overdueOnly !== query.overdueOnly}
      pastEnd={props.pastEnd}
      followUpAttempt={props.followUpAttempt}
      onOpenPlans={() => view.setTab('plans')}
      onClearSearch={view.clearSearch}
      onClearDueFilters={view.clearDueFilters}
      onCreatePlan={props.onCreatePlan}
    />
  );
}

/**
 * The rows of the chosen tab. The three lists stay mounted beside the billing rows, so a creation
 * that still saves is not lost; only their own read decides whether they can show.
 */
function MaintenanceTabResults({
  listKey,
  view,
  workspace,
  ...props
}: Omit<WorkspaceProps, 'workspace' | 'followUpAttempt'> & {
  listKey: string;
  workspace: MaintenanceWorkspace | null;
}): ReactElement {
  const { tab, billing } = view;
  // Above the keyed workspace, so a search after a lost answer keeps the attempt.
  const followUpAttempt = useCreateAttemptKeys();
  return (
    <>
      {tab === 'billing' && (
        <MaintenanceBilling view={billing} pastEnd={props.pastEnd} onClearSearch={view.clearSearch} />
      )}
      {workspace ? (
        <MaintenanceWorkspaceView
          key={listKey}
          view={view}
          workspace={workspace}
          catalogs={props.catalogs}
          query={props.query}
          preview={props.preview}
          stale={props.stale}
          pastEnd={props.pastEnd}
          followUpAttempt={followUpAttempt}
          onCommit={props.onCommit}
          onRefused={props.onRefused}
          onCreatePlan={props.onCreatePlan}
        />
      ) : (
        tab !== 'billing' && <RegionLoadError title="Die Wartungsübersicht konnte nicht geladen werden" />
      )}
    </>
  );
}

/** The way back to the first page, for an address behind the last one. */
function pastEndState(
  total: number | undefined,
  page: number,
  openPage: (page: number) => void,
): WorkspaceProps['pastEnd'] {
  return total !== undefined && page > lastListPage(total) ? pagePastTheEnd(() => openPage(1)) : null;
}

/** URL state owns server paging; the typed search and chosen tab survive pending navigation. */
function MaintenanceOfficeContent({ initial, catalogs, query }: ContentProps): ReactElement {
  const { open, setOpen } = usePageAction();
  usePageActionLoader(DIALOG_READY, false);
  const view = useMaintenanceView(query);
  const { tab, billing, shown, page, openPage } = view;
  const key = `${query.search}|${query.overdueOnly}|${query.duePage}|${query.planPage}|${query.coveragePage}`;
  const { page: workspace, stale, commitPage, discardPage } = useCommittedPage(key, initial);
  const preview = useRowPreview<{ id: string }>(
    workspace && maintenancePreviewRows(workspace, tab),
    (item) => item.id,
    `${key}|${tab}`,
  );

  const total = tab === 'billing' ? billing.live.data?.total : workspace?.totals[tab].total;
  const totals = workspace && !stale.stale ? workspace.totals : null;
  const pastEnd = pastEndState(total, page, openPage);
  return (
    <>
      {!workspace && <PageActionUnavailable />}
      {workspace && open && (
        <MaintenancePlanDialog
          open
          onOpenChange={setOpen}
          templates={catalogs?.templates ?? null}
          onSubmitted={maintenanceSubmissions.announce}
        />
      )}
      <TabTotal view={view} totals={totals} />
      <MaintenanceContentFrame
        figures={maintenanceFigures({
          totals,
          openCount: billing.openCount,
          onOpen: view.openFigure,
        })}
        controls={{
          search: { value: shown.search, onChange: view.changeSearch },
          tabs: { value: tab, onChange: view.setTab, counts: tabCounts(view, totals) },
        }}
        filter={tabFilter(view, workspace, totals)}
        results={{
          kind: 'ready',
          content: (
            <MaintenanceTabResults
              listKey={key}
              view={view}
              workspace={workspace}
              catalogs={catalogs}
              query={query}
              preview={preview}
              stale={stale.stale}
              pastEnd={pastEnd}
              onCommit={commitPage}
              onRefused={discardPage}
              onCreatePlan={() => setOpen(true)}
            />
          ),
        }}
        pagination={
          total !== undefined &&
          !pastEnd && (
            <ListPagePager
              label={TAB_WORDS[tab].pager}
              page={page}
              total={total}
              busy={view.busy}
              onPageChange={openPage}
            />
          )
        }
        detail={
          workspace &&
          preview.current && (
            <StaleRegion stale={stale.stale} onRetry={stale.onRetry} notice={null}>
              <MaintenancePreview workspace={workspace} id={preview.current.id} onClose={preview.close} />
            </StaleRegion>
          )
        }
      />
    </>
  );
}
