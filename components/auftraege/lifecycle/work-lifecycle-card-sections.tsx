'use client';

import { StaleRegion } from '@/components/shared/stale-region';
import { FieldStale, type useFieldTab } from '@/components/shared/field-record-slots';
import { type ReactElement } from 'react';
import { LockKeyhole } from 'lucide-react';

import type { LiveViewState } from '@/hooks/use-live-view';
import { Button } from '@/components/ui/button';
import type { WorkBlocker, WorkExecutionState, WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import {
  workLifecycleBlockersSection,
  WorkLifecycleResolvedBlockers,
} from './work-lifecycle-blockers-section';
import { workLifecycleDependenciesSection } from './work-lifecycle-dependencies-section';
import type { WorkLifecycleDialogOpener } from './work-lifecycle-dialog-state';
import type { OfficeStep, OfficeWork } from './work-lifecycle-office';
import { workLifecycleGatesAndHistory } from './work-lifecycle-gates-history';
import { WorkLifecycleReadinessSection } from './work-lifecycle-status';
import { FieldTransitionActions, WorkLifecycleTransitionActions } from './work-lifecycle-transition-actions';

type WorkLifecycleView = Pick<LiveViewState<WorkLifecycleSnapshot>, 'isStale' | 'isRefreshing' | 'replace'>;

/** The hint that the snapshot changed while a dialog was open, with an immediate refresh. */
export function WorkLifecycleRemoteUpdateHint({
  pending,
  refreshing,
  onRefresh,
}: {
  pending: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}): ReactElement {
  return (
    <div className="order-last flex w-full flex-wrap items-center justify-between gap-2 rounded-md border bg-panel px-3 py-2 text-sm sm:order-first">
      <span role="status" className="min-w-0 flex-1">
        Während der Eingabe hat sich der Arbeitsstand geändert.
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending}
        pending={refreshing}
        onClick={(event) => {
          // Refresh removes this button. Leave focus on a safe target for a second Enter.
          event.currentTarget.closest<HTMLElement>('[role="dialog"]')?.focus();
          onRefresh();
        }}
      >
        Aktualisieren
      </Button>
    </div>
  );
}

type WorkLifecycleCardSectionsProps = {
  failure: ReactElement | null;
  office: (OfficeStep & { work: OfficeWork }) | null;
  snapshot: WorkLifecycleSnapshot;
  transitions: readonly WorkExecutionState[];
  view: WorkLifecycleView & { staleNotice: string | null; retryReadiness: () => Promise<void> };
  refresh: LiveViewState<WorkLifecycleSnapshot>['refresh'];
  isManager: boolean;
  fieldMode: boolean;
  hasPendingDispatch: boolean;
  readOnly: boolean;
  canStart: boolean;
  parking: WorkBlocker | undefined;
  unmetDependencies: number;
  pendingState: WorkExecutionState | null;
  ownerNames: Map<string, string>;
  ownOwnerId: string | null;
  rowBusy: { isBusy: (id: string) => boolean };
  openDialog: WorkLifecycleDialogOpener;
  completeExecution: () => Promise<string | null>;
};

/** The card's actions, readiness, open items and history, marked stale while the snapshot is behind. */
function transitionActions({
  snapshot,
  transitions,
  pendingState,
  fieldMode,
  isManager,
  openDialog,
  parking,
  completeExecution,
  readOnly,
  refresh,
  hasPendingDispatch,
  canStart,
}: WorkLifecycleCardSectionsProps) {
  return readOnly ? null : fieldMode ? (
    <FieldTransitionActions
      snapshot={snapshot}
      transitions={transitions}
      isManager={isManager}
      hasPendingDispatch={hasPendingDispatch}
      canStart={canStart}
      parking={parking}
      pendingState={pendingState}
      openDialog={openDialog}
      completeExecution={completeExecution}
      refresh={refresh}
    />
  ) : (
    <WorkLifecycleTransitionActions
      snapshot={snapshot}
      transitions={transitions}
      isManager={isManager}
      parking={parking}
      pendingState={pendingState}
      openDialog={openDialog}
    />
  );
}

function UnmetDependencies({ count }: { count: number }): ReactElement {
  return (
    <p className="flex items-center gap-2 text-sm text-warning-text">
      <LockKeyhole className="size-4 shrink-0" />
      {count === 1
        ? '1 offene Voraussetzung beeinflusst'
        : `${count} offene Voraussetzungen beeinflussen`}{' '}
      die nächste Änderung.
    </p>
  );
}

/** What still holds the work up. The office's next step links to it, so it takes the focus there. */
function openPointsSection(
  {
    snapshot,
    isManager,
    readOnly,
    ownerNames,
    ownOwnerId,
    rowBusy,
    openDialog,
  }: WorkLifecycleCardSectionsProps,
  tab: ReturnType<typeof useFieldTab>,
  office: {
    record: boolean;
    focusable: boolean;
    promotedParking: Parameters<typeof workLifecycleBlockersSection>[0]['promotedParking'];
  },
): ReactElement {
  return (
    <div
      data-field-tab="work"
      hidden={Boolean(tab && tab !== 'work')}
      id="offene-punkte"
      tabIndex={office.focusable ? -1 : undefined}
      className="grid scroll-mt-28 gap-6 lg:grid-cols-2"
    >
      {workLifecycleBlockersSection({
        record: office.record,
        snapshot,
        isManager,
        readOnly,
        promotedParking: office.promotedParking,
        ownerNames,
        ownOwnerId,
        rowBusy,
        openDialog,
      })}
      {workLifecycleDependenciesSection({ record: office.record, snapshot, isManager, rowBusy, openDialog })}
    </div>
  );
}

/** The live regions stay mounted as the field worker changes tabs. */
export function workLifecycleCardSections(
  props: WorkLifecycleCardSectionsProps,
  tab: ReturnType<typeof useFieldTab>,
) {
  const { snapshot, view, isManager, openDialog, unmetDependencies } = props;
  if (props.failure) return { overview: props.failure };
  const readiness = (
    <WorkLifecycleReadinessSection
      officeChecks={props.office?.work.checks}
      snapshot={snapshot}
      onRetry={view.retryReadiness}
    />
  );
  const project = props.office?.projectSteps;
  const record = !!props.office?.jobSteps || !!project;
  const next = props.office && props.office.work.step({ ...props, office: props.office }, readiness);
  const actions = transitionActions(
    next?.promoted
      ? { ...props, transitions: props.transitions.filter((state) => state !== next.promoted) }
      : props,
  );
  const history = (props.office?.work.completion ?? workLifecycleGatesAndHistory)(snapshot, record);
  const region = { stale: view.isStale, onRetry: view.replace, notice: view.staleNotice };
  const lifecycle = (
    // On the project page the next step above already shows the notice and the retry.
    <StaleRegion {...region} {...(project && { notice: null })} className="flex flex-col gap-4">
      {!project && next?.panel}
      {tab ? (
        <div data-field-tab="work" hidden={tab !== 'work'} className="space-y-4">
          <FieldStale.Provider value={view.isStale}>{actions}</FieldStale.Provider>
        </div>
      ) : (
        actions
      )}
      {tab ? (
        <div hidden={tab !== 'details' && !(tab === 'work' && snapshot.readinessLoadFailed)}>{readiness}</div>
      ) : (
        (!record || (project && (snapshot.readiness || snapshot.readinessLoadFailed))) && readiness
      )}
      {openPointsSection(props, tab, { record, focusable: !!next, promotedParking: next?.unpark })}

      {isManager && snapshot.resolvedBlockers.length > 0 && (
        <WorkLifecycleResolvedBlockers snapshot={snapshot} openDialog={openDialog} />
      )}
      {!next && (tab ? <div hidden={tab !== 'order'}>{history}</div> : history)}
      {unmetDependencies > 0 && <UnmetDependencies count={unmetDependencies} />}
      {next && history}
    </StaleRegion>
  );
  const promotedAction = view.isStale ? undefined : next?.actionId;
  // The project record stands its next step above the jobs and the controls below them.
  if (project && next)
    return {
      overview: <StaleRegion {...region}>{next.panel}</StaleRegion>,
      controls: lifecycle,
      promotedAction,
    };
  return {
    overview: (
      <>
        {lifecycle}
        {props.office?.jobSteps?.handoverSummary?.(promotedAction === 'handover')}
      </>
    ),
  };
}
