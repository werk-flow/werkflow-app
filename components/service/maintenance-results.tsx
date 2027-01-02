'use client';

import { useState, type ReactElement } from 'react';

import { RegionContent, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { useBanner } from '@/components/ui/banner';
import { useBusyIds } from '@/hooks/use-busy-id';
import type { LiveViewState } from '@/hooks/use-live-view';
import type { CreateAttemptKeys } from '@/hooks/use-payload-attempt-key';
import type { MaintenanceCatalogs, MaintenancePlanItem, MaintenanceWorkspace } from '@/lib/maintenance/types';
import type { MaintenanceWorkspaceQuery } from '@/lib/maintenance/workspace-page';
import { MaintenanceCoverageDialog } from './maintenance-coverage-dialog';
import { MaintenanceCoverageDocumentsDialog } from './maintenance-coverage-documents-dialog';
import { MaintenanceCoverageFollowUpDialog } from './maintenance-coverage-follow-up-dialog';
import { MaintenanceDueActionDialog } from './maintenance-due-action-dialog';
import { MaintenanceDueList, type DueAction } from './maintenance-due-list';
import type { MaintenanceList, MaintenanceTab } from './maintenance-list-frame';
import { MaintenanceCoverageList, type MaintenanceCoverage } from './maintenance-lists';
import { MaintenancePlanCards, type PlanAction } from './maintenance-plan-cards';
import { MaintenancePlanDialogs } from './maintenance-plan-dialogs';
import type { MaintenanceRowPreview } from './maintenance-rows';
import { maintenanceSubmissions, useMaintenancePendingCreates } from './use-maintenance-pending-creates';

function useMaintenanceDialogTargets() {
  const [coverageDocuments, setCoverageDocuments] = useState<MaintenanceCoverage | null>(null);
  const [coverageFollowUp, setCoverageFollowUp] = useState<MaintenanceCoverage | null>(null);
  const [editPlan, setEditPlan] = useState<MaintenancePlanItem | null>(null);
  const [contractPlan, setContractPlan] = useState<MaintenancePlanItem | null>(null);
  const [planAction, setPlanAction] = useState<PlanAction | null>(null);
  const [dueAction, setDueAction] = useState<DueAction | null>(null);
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
  };
}

type MaintenanceDialogTargets = ReturnType<typeof useMaintenanceDialogTargets>;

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

type ResultsProps = {
  workspace: MaintenanceWorkspace;
  catalogs: MaintenanceCatalogs | null;
  query: MaintenanceWorkspaceQuery;
  tab: MaintenanceTab;
  preview: MaintenanceRowPreview;
  stale: boolean;
  /** The rows still follow the filter before the one just chosen. */
  switching: boolean;
  pastEnd: RegionState | null;
  /** Kept by the page: a search, a filter or another page mounts this component anew. */
  followUpAttempt: CreateAttemptKeys;
  live: Pick<LiveViewState<MaintenanceWorkspace>, 'replace' | 'refresh' | 'invalidate'>;
  onOpenPlans: () => void;
  onClearSearch: () => void;
  onClearDueFilters: () => void;
  onCreatePlan: () => void;
};

type RowsProps = Pick<
  ResultsProps,
  'workspace' | 'query' | 'preview' | 'onOpenPlans' | 'onClearSearch' | 'onClearDueFilters' | 'onCreatePlan'
> & {
  list: MaintenanceList;
  pending: Pick<ReturnType<typeof useMaintenancePendingCreates>, 'pendingPlans' | 'pendingCoverages'>;
  targets: MaintenanceDialogTargets;
  isBusy: (id: string) => boolean;
  onCreateCoverage: () => void;
};

function ResultRows({ list, workspace, pending, targets, ...props }: RowsProps): ReactElement {
  switch (list) {
    case 'due':
      return (
        <MaintenanceDueList
          openDue={workspace.dueWork}
          hasAnyDue={workspace.totals.due.hasAny}
          overdueOnly={props.query.overdueOnly}
          onResetFilters={props.onClearDueFilters}
          onOpenPlans={props.onOpenPlans}
          isBusy={props.isBusy}
          onDueActionClick={targets.setDueAction}
          preview={props.preview}
        />
      );
    case 'plans':
      return (
        <MaintenancePlanCards
          plans={workspace.plans}
          hasAnyPlan={workspace.totals.plans.hasAny}
          onResetSearch={props.onClearSearch}
          pendingPlans={pending.pendingPlans}
          isBusy={props.isBusy}
          onEditClick={targets.setEditPlan}
          onContractClick={targets.setContractPlan}
          onActionClick={targets.setPlanAction}
          onCreate={props.onCreatePlan}
          preview={props.preview}
        />
      );
    case 'coverages':
      return (
        <MaintenanceCoverageList
          coverages={workspace.coverages}
          hasAnyCoverage={workspace.totals.coverages.hasAny}
          onResetSearch={props.onClearSearch}
          pendingCoverages={pending.pendingCoverages}
          onFollowUpClick={targets.setCoverageFollowUp}
          onDocumentsClick={targets.setCoverageDocuments}
          onCreate={props.onCreateCoverage}
          preview={props.preview}
        />
      );
  }
}

/** The rows of one committed query, the pending creations and the dialogs of a row. */
export function MaintenanceResults(props: ResultsProps): ReactElement {
  const { workspace, catalogs, query, tab, pastEnd, live } = props;
  const targets = useMaintenanceDialogTargets();
  const [createCoverage, setCreateCoverage] = useState(false);
  const { showBanner } = useBanner();
  // Row- and card-scoped settle window after a dialog action: the touched
  // plan or due row shows the indicator until the live read lands.
  const settling = useBusyIds();
  const pending = useMaintenancePendingCreates({
    workspace,
    liveRefresh: live.refresh,
    liveInvalidate: live.invalidate,
    showBanner,
  });
  // Pending creations stay in view past the last page.
  const pendingCount = {
    due: 0,
    plans: pending.pendingPlans.length,
    coverages: pending.pendingCoverages.length,
    billing: 0,
  }[tab];

  return (
    <>
      {tab !== 'billing' && (
        <StaleRegion stale={props.stale} onRetry={live.replace}>
          {pastEnd && pendingCount === 0 ? (
            <RegionContent state={pastEnd} />
          ) : (
            <div inert={props.switching} aria-busy={props.switching}>
              <ResultRows
                list={tab}
                workspace={workspace}
                query={query}
                preview={props.preview}
                pending={pending}
                targets={targets}
                isBusy={settling.isBusy}
                onOpenPlans={props.onOpenPlans}
                onClearSearch={props.onClearSearch}
                onClearDueFilters={props.onClearDueFilters}
                onCreatePlan={props.onCreatePlan}
                onCreateCoverage={() => setCreateCoverage(true)}
              />
            </div>
          )}
        </StaleRegion>
      )}
      <MaintenanceWorkspaceDialogs
        targets={targets}
        followUpAttempt={props.followUpAttempt}
        currentActorId={workspace.currentActorId}
        catalogs={catalogs}
        settleOn={(id) => () => void settling.run(id, live.refresh)}
      />
      {createCoverage && (
        <MaintenanceCoverageDialog
          open
          onOpenChange={setCreateCoverage}
          onSubmitted={maintenanceSubmissions.announce}
        />
      )}
    </>
  );
}
