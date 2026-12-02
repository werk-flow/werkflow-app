'use client';

import { useState, type ReactElement } from 'react';
import { FileCheck2, Plus } from 'lucide-react';

import { useOrganization } from '@/components/organization/organization-context';
import { ListPagination } from '@/components/shared/list-pagination';
import { useBanner } from '@/components/ui/banner';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useLiveView } from '@/hooks/use-live-view';
import { readInBackground } from '@/lib/data/background-read-client';
import type { MaintenanceCatalogs, MaintenancePlanItem, MaintenanceWorkspace } from '@/lib/maintenance/types';
import {
  MAINTENANCE_DUE_FILTER_PARAM,
  MAINTENANCE_OVERDUE_FILTER_VALUE,
  MAINTENANCE_PAGE_PARAMS,
  type MaintenanceWorkspaceQuery,
} from '@/lib/maintenance/workspace-page';
import { MaintenanceBilling, type BillingView } from './maintenance-billing';
import { useMaintenanceBilling } from './use-maintenance-billing';
import { MaintenanceCoverageDialog } from './maintenance-coverage-dialog';
import { MaintenanceCoverageDocumentsDialog } from './maintenance-coverage-documents-dialog';
import { MaintenanceCoverageFollowUpDialog } from './maintenance-coverage-follow-up-dialog';
import { MaintenanceDueActionDialog } from './maintenance-due-action-dialog';
import {
  MaintenanceCoverageList,
  MaintenanceDueFilter,
  MaintenanceDueList,
  type DueAction,
  type MaintenanceCoverage,
} from './maintenance-lists';
import { MaintenancePlanActionDialog } from './maintenance-plan-action-dialog';
import { MaintenancePlanCards, type PlanAction } from './maintenance-plan-cards';
import { MaintenancePlanDialog } from './maintenance-plan-dialog';
import { maintenanceSubmissions, useMaintenancePendingCreates } from './use-maintenance-pending-creates';

type MaintenanceList = keyof typeof MAINTENANCE_PAGE_PARAMS;
type MaintenanceTab = MaintenanceList | 'billing';

/**
 * The server selects one page of each list: the search, the counts and the
 * page boundaries apply in the database, and the URL owns that state. The
 * typed search stays ahead of the URL while the read is under way; each
 * committed query remounts the results. The chosen tab survives paging.
 */
export function MaintenanceContent({
  initial,
  catalogs,
  query,
}: {
  initial: MaintenanceWorkspace;
  /** Null: the catalog read failed; the dialog fields that need it show the failure. */
  catalogs: MaintenanceCatalogs | null;
  query: MaintenanceWorkspaceQuery;
}): ReactElement {
  const navigation = useListNavigation();
  const [search, setSearch] = useState(query.search);
  const [tab, setTab] = useState<MaintenanceTab>('due');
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
      />
    </>
  );
}

function isMaintenanceList(value: string): value is MaintenanceTab {
  return value === 'billing' || Object.hasOwn(MAINTENANCE_PAGE_PARAMS, value);
}

/** The record each workspace dialog is open for, or null while it is closed. */
function useMaintenanceDialogTargets() {
  const [coverageDocuments, setCoverageDocuments] = useState<MaintenanceCoverage | null>(null);
  const [coverageFollowUp, setCoverageFollowUp] = useState<MaintenanceCoverage | null>(null);
  const [editPlan, setEditPlan] = useState<MaintenancePlanItem | null>(null);
  const [planAction, setPlanAction] = useState<PlanAction | null>(null);
  const [dueAction, setDueAction] = useState<DueAction | null>(null);
  return {
    coverageDocuments,
    setCoverageDocuments,
    coverageFollowUp,
    setCoverageFollowUp,
    editPlan,
    setEditPlan,
    planAction,
    setPlanAction,
    dueAction,
    setDueAction,
  };
}

type MaintenanceDialogTargets = ReturnType<typeof useMaintenanceDialogTargets>;

type MaintenanceTabsProps = {
  billing: BillingView;
  workspace: MaintenanceWorkspace;
  query: MaintenanceWorkspaceQuery;
  tab: MaintenanceTab;
  onTabChange: (tab: MaintenanceTab) => void;
  busy: boolean;
  onPageChange: (list: MaintenanceList, page: number) => void;
  onOverdueOnlyChange: (overdueOnly: boolean) => void;
  isBusy: (id: string) => boolean;
  pendingPlans: ReturnType<typeof useMaintenancePendingCreates>['pendingPlans'];
  pendingCoverages: ReturnType<typeof useMaintenancePendingCreates>['pendingCoverages'];
  targets: MaintenanceDialogTargets;
};

function MaintenanceTabList({
  totals,
  billing,
}: {
  totals: MaintenanceWorkspace['totals'];
  billing: BillingView;
}): ReactElement {
  return (
    <TabsList aria-label="Wartungsbereiche">
      <TabsTrigger value="due">
        Fälligkeiten <span className="text-xs text-muted-foreground">{totals.due.total}</span>
      </TabsTrigger>
      <TabsTrigger value="plans">
        Pläne <span className="text-xs text-muted-foreground">{totals.plans.total}</span>
      </TabsTrigger>
      <TabsTrigger value="coverages">
        Abdeckungen <span className="text-xs text-muted-foreground">{totals.coverages.total}</span>
      </TabsTrigger>
      <TabsTrigger value="billing">
        Abrechnung{' '}
        <span className="text-xs text-muted-foreground">{billing.live.data?.openCount ?? '…'}</span>
      </TabsTrigger>
    </TabsList>
  );
}

/** The due list with its „Überfällig“ filter and its page controls. */
function MaintenanceDueTab({
  workspace,
  query,
  busy,
  onPageChange,
  onOverdueOnlyChange,
  isBusy,
  onDueActionClick,
}: {
  workspace: MaintenanceWorkspace;
  query: MaintenanceWorkspaceQuery;
  busy: boolean;
  onPageChange: (page: number) => void;
  onOverdueOnlyChange: (overdueOnly: boolean) => void;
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

/** The three lists, each with its count in the tab and its page controls. */
function MaintenanceTabs({
  billing,
  workspace,
  query,
  tab,
  onTabChange,
  busy,
  onPageChange,
  onOverdueOnlyChange,
  isBusy,
  pendingPlans,
  pendingCoverages,
  targets,
}: MaintenanceTabsProps): ReactElement {
  const { totals } = workspace;
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        if (isMaintenanceList(value)) onTabChange(value);
      }}
      className="gap-4"
    >
      <MaintenanceTabList totals={totals} billing={billing} />
      <TabsContent value="billing" className="space-y-3">
        <MaintenanceBilling view={billing} />
      </TabsContent>
      <TabsContent value="due" className="space-y-3">
        <MaintenanceDueTab
          workspace={workspace}
          query={query}
          busy={busy}
          onPageChange={(page) => onPageChange('due', page)}
          onOverdueOnlyChange={onOverdueOnlyChange}
          isBusy={isBusy}
          onDueActionClick={targets.setDueAction}
        />
      </TabsContent>
      <TabsContent value="plans" className="space-y-3">
        <MaintenancePlanCards
          plans={workspace.plans}
          hasAnyPlan={totals.plans.hasAny}
          pendingPlans={pendingPlans}
          isBusy={isBusy}
          onEditClick={targets.setEditPlan}
          onActionClick={targets.setPlanAction}
        />
        <ListPagination
          label="Wartungspläne"
          page={query.planPage}
          total={totals.plans.total}
          busy={busy}
          onPageChange={(page) => onPageChange('plans', page)}
        />
      </TabsContent>
      <TabsContent value="coverages" className="space-y-3">
        <MaintenanceCoverageList
          coverages={workspace.coverages}
          hasAnyCoverage={totals.coverages.hasAny}
          pendingCoverages={pendingCoverages}
          onFollowUpClick={targets.setCoverageFollowUp}
          onDocumentsClick={targets.setCoverageDocuments}
        />
        <ListPagination
          label="Abdeckungen"
          page={query.coveragePage}
          total={totals.coverages.total}
          busy={busy}
          onPageChange={(page) => onPageChange('coverages', page)}
        />
      </TabsContent>
    </Tabs>
  );
}

/** The dialog of the chosen record, mounted while its target is set. */
function MaintenanceWorkspaceDialogs({
  targets,
  currentActorId,
  catalogs,
  settleOn,
}: {
  targets: MaintenanceDialogTargets;
  currentActorId: MaintenanceWorkspace['currentActorId'];
  catalogs: MaintenanceCatalogs | null;
  settleOn: (id: string) => () => void;
}): ReactElement {
  const { coverageDocuments, setCoverageDocuments, coverageFollowUp, setCoverageFollowUp } = targets;
  const { editPlan, setEditPlan, planAction, setPlanAction, dueAction, setDueAction } = targets;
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
          onOpenChange={(open) => {
            if (!open) setCoverageFollowUp(null);
          }}
          coverage={coverageFollowUp}
          currentActorId={currentActorId}
          owners={catalogs?.followUpOwners ?? null}
        />
      )}
      {editPlan && (
        <MaintenancePlanDialog
          open
          onOpenChange={(open) => {
            if (!open) setEditPlan(null);
          }}
          templates={catalogs?.templates ?? null}
          initial={editPlan}
          onSaved={settleOn(editPlan.id)}
        />
      )}
      {planAction && (
        <MaintenancePlanActionDialog
          open
          onOpenChange={(open) => {
            if (!open) setPlanAction(null);
          }}
          {...planAction}
          onSaved={settleOn(planAction.plan.id)}
        />
      )}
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

/** One committed query: its live read, the three lists with their page controls, and the dialogs. */
function MaintenanceWorkspaceView({
  billing,
  initial,
  catalogs,
  query,
  tab,
  onTabChange,
  busy,
  onPageChange,
  onOverdueOnlyChange,
}: {
  billing: BillingView;
  initial: MaintenanceWorkspace;
  catalogs: MaintenanceCatalogs | null;
  query: MaintenanceWorkspaceQuery;
  tab: MaintenanceTab;
  onTabChange: (tab: MaintenanceTab) => void;
  busy: boolean;
  onPageChange: (list: MaintenanceList, page: number) => void;
  onOverdueOnlyChange: (overdueOnly: boolean) => void;
}): ReactElement {
  const { activeOrgId } = useOrganization();
  const targets = useMaintenanceDialogTargets();
  // Reads over GET, outside the Server Action queue the dialogs' saves use,
  // through the reader of the first render.
  const live = useLiveView({
    tables: ['maintenance_coverages', 'maintenance_plans', 'maintenance_due_work'],
    initialData: initial,
    coalesceWhileReading: true,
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
  const workspace = live.data ?? initial;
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
      <StaleRegion stale={live.isStale} onRetry={live.refresh}>
        <MaintenanceTabs
          billing={billing}
          workspace={workspace}
          query={query}
          tab={tab}
          onTabChange={onTabChange}
          busy={busy}
          onPageChange={onPageChange}
          onOverdueOnlyChange={onOverdueOnlyChange}
          isBusy={settling.isBusy}
          pendingPlans={pendingPlans}
          pendingCoverages={pendingCoverages}
          targets={targets}
        />
      </StaleRegion>
      <MaintenanceWorkspaceDialogs
        targets={targets}
        currentActorId={workspace.currentActorId}
        catalogs={catalogs}
        settleOn={settleOn}
      />
    </>
  );
}

/** The toolbar actions; the page renders them beside the h2, ahead of the workspace. */
export function MaintenanceCreateButtons({
  templates,
}: {
  /** Null: the catalog read failed, and the plan dialog's template field shows it. */
  templates: MaintenanceCatalogs['templates'] | null;
}): ReactElement {
  const [planDialogOpen, setPlanDialogOpen] = useState(false);
  const [coverageDialogOpen, setCoverageDialogOpen] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={() => setCoverageDialogOpen(true)}>
        <FileCheck2 className="size-4" />
        Abdeckung erfassen
      </Button>
      <Button type="button" onClick={() => setPlanDialogOpen(true)}>
        <Plus className="size-4" />
        Wartungsplan anlegen
      </Button>
      {planDialogOpen && (
        <MaintenancePlanDialog
          open
          onOpenChange={setPlanDialogOpen}
          templates={templates}
          onSubmitted={maintenanceSubmissions.announce}
        />
      )}
      {coverageDialogOpen && (
        <MaintenanceCoverageDialog
          open
          onOpenChange={setCoverageDialogOpen}
          onSubmitted={maintenanceSubmissions.announce}
        />
      )}
    </div>
  );
}
