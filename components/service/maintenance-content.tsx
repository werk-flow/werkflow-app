'use client';

import { useState, type ReactElement } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import { ListPagination } from '@/components/shared/list-pagination';
import { useBanner } from '@/components/ui/banner';
import { StaleRegion } from '@/components/shared/stale-region';
import { SearchInput } from '@/components/ui/search-input';
import { TabsContent } from '@/components/ui/tabs';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useLiveView } from '@/hooks/use-live-view';
import { useCreateAttemptKeys, type CreateAttemptKeys } from '@/hooks/use-payload-attempt-key';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { readInBackground } from '@/lib/data/background-read-client';
import { MEMBER_ACCESS_TABLES } from '@/lib/realtime/tables';
import type { MaintenanceCatalogs, MaintenancePlanItem, MaintenanceWorkspace } from '@/lib/maintenance/types';
import {
  MAINTENANCE_DUE_FILTER_PARAM,
  MAINTENANCE_OVERDUE_FILTER_VALUE,
  MAINTENANCE_PAGE_PARAMS,
  type MaintenanceWorkspaceQuery,
} from '@/lib/maintenance/workspace-page';
import { MaintenanceOfficeBoundary, type BillingView } from './maintenance-billing';
import { useMaintenanceBilling } from './use-maintenance-billing';
import {
  MaintenanceTabsShell,
  MaintenanceWorkspaceFailure,
  type MaintenanceTab,
} from './maintenance-tabs-shell';
import { MaintenanceCoverageDocumentsDialog } from './maintenance-coverage-documents-dialog';
import { MaintenanceCoverageFollowUpDialog } from './maintenance-coverage-follow-up-dialog';
import { MaintenanceCreateDialogs, type MaintenanceCreation } from './maintenance-create';
import { MaintenanceDueActionDialog } from './maintenance-due-action-dialog';
import { MaintenanceDueFilter, MaintenanceDueList, type DueAction } from './maintenance-due-list';
import { MaintenanceCoverageList, type MaintenanceCoverage } from './maintenance-lists';
import { MaintenancePlanCards, type PlanAction } from './maintenance-plan-cards';
import { MaintenancePlanDialogs } from './maintenance-plan-dialogs';
import { useMaintenancePendingCreates } from './use-maintenance-pending-creates';

type MaintenanceList = keyof typeof MAINTENANCE_PAGE_PARAMS;

/** URL state owns server paging; the typed search and chosen tab survive pending navigation. */
export function MaintenanceContent(props: Parameters<typeof MaintenanceOfficeContent>[0]): ReactElement {
  // The page reads who can take over a follow-up, outside the lists' live view.
  useRealtimeRouterRefresh({ tables: MEMBER_ACCESS_TABLES });
  return (
    <MaintenanceOfficeBoundary>
      <MaintenanceOfficeContent {...props} />
    </MaintenanceOfficeBoundary>
  );
}

function MaintenanceOfficeContent({
  initial,
  catalogs,
  query,
}: {
  initial: MaintenanceWorkspace | null;
  /** Null: the catalog read failed; the dialog fields that need it show the failure. */
  catalogs: MaintenanceCatalogs | null;
  query: MaintenanceWorkspaceQuery;
}): ReactElement {
  const navigation = useListNavigation();
  const [search, setSearch] = useState(query.search);
  const [tab, setTab] = useState<MaintenanceTab>('due');
  // Above the keyed workspace, so a search after a lost answer keeps the attempt.
  const followUpAttempt = useCreateAttemptKeys();
  const billing = useMaintenanceBilling(query.search, tab === 'billing', navigation);
  const shownSearch = navigation.busy ? search : query.search;

  function changeSearch(value: string): void {
    setSearch(value);
    navigation.navigate(
      {
        q: value,
        billingPage: null,
        [MAINTENANCE_PAGE_PARAMS.due]: null,
        [MAINTENANCE_PAGE_PARAMS.plans]: null,
        [MAINTENANCE_PAGE_PARAMS.coverages]: null,
      },
      250,
    );
  }

  return (
    <>
      <SearchInput
        value={shownSearch}
        onValueChange={changeSearch}
        aria-label="Wartung durchsuchen"
        placeholder="Plan, Kunde, Einsatzort, Auftrag oder Anlage suchen…"
      />
      <MaintenanceWorkspaceView
        key={`${query.search}|${query.overdueOnly}|${query.duePage}|${query.planPage}|${query.coveragePage}`}
        billing={billing}
        followUpAttempt={followUpAttempt}
        initial={initial}
        catalogs={catalogs}
        query={query}
        tab={tab}
        onTabChange={setTab}
        busy={navigation.busy}
        onPageChange={(list, page) => navigation.navigate({ [MAINTENANCE_PAGE_PARAMS[list]]: page })}
        onOverdueOnlyChange={(overdueOnly) =>
          navigation.navigate({
            [MAINTENANCE_DUE_FILTER_PARAM]: overdueOnly ? MAINTENANCE_OVERDUE_FILTER_VALUE : null,
            [MAINTENANCE_PAGE_PARAMS.due]: null,
          })
        }
        onResetSearch={(overdueToo) => {
          setSearch('');
          navigation.navigate({
            q: null,
            billingPage: null,
            ...(overdueToo ? { [MAINTENANCE_DUE_FILTER_PARAM]: null } : {}),
            [MAINTENANCE_PAGE_PARAMS.due]: null,
            [MAINTENANCE_PAGE_PARAMS.plans]: null,
            [MAINTENANCE_PAGE_PARAMS.coverages]: null,
          });
        }}
      />
    </>
  );
}

function useMaintenanceDialogTargets() {
  const [coverageDocuments, setCoverageDocuments] = useState<MaintenanceCoverage | null>(null);
  const [coverageFollowUp, setCoverageFollowUp] = useState<MaintenanceCoverage | null>(null);
  const [editPlan, setEditPlan] = useState<MaintenancePlanItem | null>(null);
  const [contractPlan, setContractPlan] = useState<MaintenancePlanItem | null>(null);
  const [planAction, setPlanAction] = useState<PlanAction | null>(null);
  const [dueAction, setDueAction] = useState<DueAction | null>(null);
  const [create, setCreate] = useState<MaintenanceCreation | null>(null);
  return {
    coverageDocuments,
    setCoverageDocuments,
    coverageFollowUp,
    setCoverageFollowUp,
    editPlan,
    setEditPlan,
    contractPlan,
    setContractPlan,
    planAction,
    setPlanAction,
    dueAction,
    setDueAction,
    create,
    setCreate,
  };
}

type MaintenanceDialogTargets = ReturnType<typeof useMaintenanceDialogTargets>;

type MaintenanceTabsProps = {
  billing: BillingView;
  stale: boolean;
  onRetry: () => Promise<void>;
  workspace: MaintenanceWorkspace | null;
  query: MaintenanceWorkspaceQuery;
  tab: MaintenanceTab;
  onTabChange: (tab: MaintenanceTab) => void;
  busy: boolean;
  onPageChange: (list: MaintenanceList, page: number) => void;
  onOverdueOnlyChange: (overdueOnly: boolean) => void;
  onResetSearch: (overdueToo: boolean) => void; // Only Fälligkeiten's reset also clears „Überfällig“.
  isBusy: (id: string) => boolean;
  pendingPlans: ReturnType<typeof useMaintenancePendingCreates>['pendingPlans'];
  pendingCoverages: ReturnType<typeof useMaintenancePendingCreates>['pendingCoverages'];
  targets: MaintenanceDialogTargets;
};

function MaintenanceDueTab({
  workspace,
  query,
  busy,
  onPageChange,
  onOverdueOnlyChange,
  onResetFilters,
  onOpenPlans,
  isBusy,
  onDueActionClick,
}: {
  workspace: MaintenanceWorkspace;
  query: MaintenanceWorkspaceQuery;
  busy: boolean;
  onPageChange: (page: number) => void;
  onOverdueOnlyChange: (overdueOnly: boolean) => void;
  onResetFilters: () => void;
  onOpenPlans: () => void;
  isBusy: (id: string) => boolean;
  onDueActionClick: (action: DueAction) => void;
}): ReactElement {
  return (
    <>
      {/* Without any due work there is nothing to filter. */}
      {workspace.totals.due.hasAny && (
        <MaintenanceDueFilter
          overdueOnly={query.overdueOnly}
          overdueCount={workspace.totals.due.overdue}
          busy={busy}
          onChange={onOverdueOnlyChange}
        />
      )}
      <MaintenanceDueList
        openDue={workspace.dueWork}
        hasAnyDue={workspace.totals.due.hasAny}
        overdueOnly={query.overdueOnly}
        onResetFilters={onResetFilters}
        onOpenPlans={onOpenPlans}
        isBusy={isBusy}
        onDueActionClick={onDueActionClick}
      />
      <ListPagination
        label="Fälligkeiten"
        page={query.duePage}
        total={workspace.totals.due.total}
        busy={busy}
        onPageChange={onPageChange}
      />
    </>
  );
}

function MaintenanceCoveragesTab({
  workspace,
  query,
  busy,
  onPageChange,
  onResetSearch,
  pendingCoverages,
  targets,
}: Pick<MaintenanceTabsProps, 'query' | 'busy' | 'pendingCoverages' | 'targets'> & {
  workspace: MaintenanceWorkspace;
  onPageChange: (page: number) => void;
  onResetSearch: () => void;
}): ReactElement {
  return (
    <>
      <MaintenanceCoverageList
        coverages={workspace.coverages}
        hasAnyCoverage={workspace.totals.coverages.hasAny}
        onResetSearch={onResetSearch}
        pendingCoverages={pendingCoverages}
        onFollowUpClick={targets.setCoverageFollowUp}
        onDocumentsClick={targets.setCoverageDocuments}
        onCreate={() => targets.setCreate('coverage')}
      />
      <ListPagination
        label="Wartungsverträge"
        page={query.coveragePage}
        total={workspace.totals.coverages.total}
        busy={busy}
        onPageChange={onPageChange}
      />
    </>
  );
}

function MaintenanceTabs({
  billing,
  stale,
  onRetry,
  workspace,
  query,
  tab,
  onTabChange,
  busy,
  onPageChange,
  onOverdueOnlyChange,
  onResetSearch,
  isBusy,
  pendingPlans,
  pendingCoverages,
  targets,
}: MaintenanceTabsProps): ReactElement {
  return (
    <MaintenanceTabsShell
      tab={tab}
      onTabChange={onTabChange}
      totals={workspace?.totals ?? null}
      billing={billing}
      onClearSearch={() => onResetSearch(false)}
    >
      {workspace ? (
        <StaleRegion stale={stale && tab !== 'billing'} onRetry={onRetry}>
          <TabsContent value="due" className="space-y-3">
            <MaintenanceDueTab
              workspace={workspace}
              query={query}
              busy={busy}
              onPageChange={(page) => onPageChange('due', page)}
              onOverdueOnlyChange={onOverdueOnlyChange}
              onResetFilters={() => onResetSearch(true)}
              onOpenPlans={() => onTabChange('plans')}
              isBusy={isBusy}
              onDueActionClick={targets.setDueAction}
            />
          </TabsContent>
          <TabsContent value="plans" className="space-y-3">
            <MaintenancePlanCards
              plans={workspace.plans}
              hasAnyPlan={workspace.totals.plans.hasAny}
              onResetSearch={() => onResetSearch(false)}
              pendingPlans={pendingPlans}
              isBusy={isBusy}
              onEditClick={targets.setEditPlan}
              onContractClick={targets.setContractPlan}
              onActionClick={targets.setPlanAction}
              onCreate={() => targets.setCreate('plan')}
            />
            <ListPagination
              label="Wartungspläne"
              page={query.planPage}
              total={workspace.totals.plans.total}
              busy={busy}
              onPageChange={(page) => onPageChange('plans', page)}
            />
          </TabsContent>
          <TabsContent value="coverages" className="space-y-3">
            <MaintenanceCoveragesTab
              workspace={workspace}
              query={query}
              busy={busy}
              onPageChange={(page) => onPageChange('coverages', page)}
              onResetSearch={() => onResetSearch(false)}
              pendingCoverages={pendingCoverages}
              targets={targets}
            />
          </TabsContent>
        </StaleRegion>
      ) : (
        <MaintenanceWorkspaceFailure />
      )}
    </MaintenanceTabsShell>
  );
}

function MaintenanceWorkspaceDialogs({
  targets,
  followUpAttempt,
  currentActorId,
  catalogs,
  settleOn,
}: {
  targets: MaintenanceDialogTargets;
  followUpAttempt: CreateAttemptKeys;
  currentActorId: MaintenanceWorkspace['currentActorId'];
  catalogs: MaintenanceCatalogs | null;
  settleOn: (id: string) => () => void;
}): ReactElement {
  const { coverageDocuments, setCoverageDocuments, coverageFollowUp, setCoverageFollowUp } = targets;
  const { dueAction, setDueAction } = targets;
  return (
    <>
      {coverageDocuments && (
        <MaintenanceCoverageDocumentsDialog
          open
          onOpenChange={(open) => {
            if (!open) setCoverageDocuments(null);
          }}
          coverage={coverageDocuments}
        />
      )}
      {coverageFollowUp && (
        <MaintenanceCoverageFollowUpDialog
          open
          attempt={followUpAttempt}
          onOpenChange={(open) => {
            if (!open) setCoverageFollowUp(null);
          }}
          coverage={coverageFollowUp}
          currentActorId={currentActorId}
          owners={catalogs?.followUpOwners ?? null}
        />
      )}
      <MaintenancePlanDialogs targets={targets} catalogs={catalogs} settleOn={settleOn} />
      <MaintenanceCreateDialogs
        create={targets.create}
        onClose={() => targets.setCreate(null)}
        templates={catalogs?.templates ?? null}
      />
      {dueAction && (
        <MaintenanceDueActionDialog
          open
          onOpenChange={(open) => {
            if (!open) setDueAction(null);
          }}
          due={dueAction.due}
          defaultAction={dueAction.defaultAction}
          plannedDurationMinutes={dueAction.due.plannedDurationMinutes}
          currentActorId={currentActorId}
          owners={catalogs?.followUpOwners ?? null}
          onSaved={settleOn(dueAction.due.id)}
        />
      )}
    </>
  );
}

type MaintenanceTabsRouteProps = Pick<
  MaintenanceTabsProps,
  | 'billing'
  | 'query'
  | 'tab'
  | 'onTabChange'
  | 'busy'
  | 'onPageChange'
  | 'onOverdueOnlyChange'
  | 'onResetSearch'
>;

function MaintenanceWorkspaceView({
  followUpAttempt,
  initial,
  catalogs,
  ...routeProps
}: MaintenanceTabsRouteProps & {
  followUpAttempt: CreateAttemptKeys;
  initial: MaintenanceWorkspace | null;
  catalogs: MaintenanceCatalogs | null;
}): ReactElement {
  const { query } = routeProps;
  const { activeOrgId } = useOrganization();
  const targets = useMaintenanceDialogTargets();
  // Reuse the first-render reader outside the dialogs' Server Action queue.
  const live = useLiveView({
    tables: ['maintenance_coverages', 'maintenance_plans', 'maintenance_due_work'],
    initialData: initial,
    read: async ({ signal }) => {
      if (!activeOrgId) return { ok: false as const };
      const result = await readInBackground(
        'maintenance-workspace',
        { ...query, organizationId: activeOrgId },
        signal,
      );
      return result.success
        ? { ok: true as const, data: result.workspace }
        : { ok: false as const, error: result.error };
    },
  });
  // The server seed owns the toolbar too; only a route retry recovers an initial failure.
  const workspace = initial === null ? null : (live.data ?? initial);
  const { showBanner } = useBanner();
  // Row- and card-scoped settle window after a dialog action: the touched
  // plan or due row shows the indicator until the live read lands.
  const settling = useBusyIds();
  const settleOn = (id: string) => () => void settling.run(id, live.refresh);
  const liveRefresh = live.refresh;
  const liveInvalidate = live.invalidate;
  const { pendingPlans, pendingCoverages } = useMaintenancePendingCreates({
    workspace,
    liveRefresh,
    liveInvalidate,
    showBanner,
  });

  return (
    <>
      <MaintenanceTabs
        {...routeProps}
        stale={live.isStale}
        onRetry={live.replace}
        workspace={workspace}
        isBusy={settling.isBusy}
        pendingPlans={pendingPlans}
        pendingCoverages={pendingCoverages}
        targets={targets}
      />
      {workspace && (
        <MaintenanceWorkspaceDialogs
          targets={targets}
          followUpAttempt={followUpAttempt}
          currentActorId={workspace.currentActorId}
          catalogs={catalogs}
          settleOn={settleOn}
        />
      )}
    </>
  );
}
