'use client';

import { StaleRegion } from '@/components/shared/stale-region';
import { FieldStale, type useFieldTab } from '@/components/shared/field-record-slots';
import { type ReactElement } from 'react';
import { LockKeyhole } from 'lucide-react';

import type { LiveViewState } from '@/hooks/use-live-view';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import type { WorkBlocker, WorkExecutionState, WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import {
  workLifecycleBlockersSection,
  WorkLifecycleResolvedBlockers,
} from './work-lifecycle-blockers-section';
import { workLifecycleDependenciesSection } from './work-lifecycle-dependencies-section';
import type { WorkLifecycleDialogOpener } from './work-lifecycle-dialog-state';
import { officeWorkStep, type OfficeStep } from './work-lifecycle-office';
import { workLifecycleGatesAndHistory } from './work-lifecycle-gates-history';
import { WorkLifecycleReadinessSection } from './work-lifecycle-status';
import { FieldTransitionActions, WorkLifecycleTransitionActions } from './work-lifecycle-transition-actions';

type WorkLifecycleView = Pick<LiveViewState<WorkLifecycleSnapshot>, 'isStale' | 'isRefreshing' | 'replace'>;

/** The hint that the snapshot changed while a dialog was open, with an immediate refresh. */
export function WorkLifecycleRemoteUpdateHint({
  view,
  onRefresh,
}: {
  view: WorkLifecycleView;
  onRefresh: () => void;
}): ReactElement {
  return (
    <div className="flex items-center justify-between rounded-md border bg-panel px-3 py-2 text-sm">
      <span>Während der Eingabe hat sich der Arbeitsstand geändert.</span>
      <Button type="button" size="sm" variant="outline" disabled={view.isRefreshing} onClick={onRefresh}>
        <InlinePending active={view.isRefreshing} label="Wird aktualisiert" />
        Aktualisieren
      </Button>
    </div>
  );
}

type WorkLifecycleCardSectionsProps = {
  failure: ReactElement | null;
  office: OfficeStep | null;
  snapshot: WorkLifecycleSnapshot;
  transitions: readonly WorkExecutionState[];
  view: WorkLifecycleView;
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

/** The live regions stay mounted as the field worker changes tabs. */
export function workLifecycleCardSections(
  props: WorkLifecycleCardSectionsProps,
  tab: ReturnType<typeof useFieldTab>,
) {
  const {
    snapshot,
    view,
    isManager,
    openDialog,
    unmetDependencies,
    readOnly,
    ownerNames,
    ownOwnerId,
    rowBusy,
  } = props;
  if (props.failure) return { overview: props.failure };
  const readiness = (
    <WorkLifecycleReadinessSection office={!!props.office} snapshot={snapshot} onRetry={view.replace} />
  );
  const project = props.office?.projectSteps;
  const record = !!props.office?.jobSteps?.record || !!project;
  const next = props.office && officeWorkStep({ ...props, office: props.office }, readiness);
  const actions = transitionActions(
    next?.promoted
      ? { ...props, transitions: props.transitions.filter((state) => state !== next.promoted) }
      : props,
  );
  const history = workLifecycleGatesAndHistory({ snapshot, office: !!next, separateHistory: record });
  const lifecycle = (
    <StaleRegion stale={view.isStale} onRetry={view.replace} className="flex flex-col gap-4">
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
      <div
        data-field-tab="work"
        hidden={Boolean(tab && tab !== 'work')}
        id="offene-punkte"
        tabIndex={next ? -1 : undefined}
        className="grid scroll-mt-28 gap-6 lg:grid-cols-2"
      >
        {workLifecycleBlockersSection({
          record,
          snapshot,
          isManager,
          readOnly,
          promotedParking: next?.unpark,
          ownerNames,
          ownOwnerId,
          rowBusy,
          openDialog,
        })}
        {workLifecycleDependenciesSection({ record, snapshot, isManager, rowBusy, openDialog })}
      </div>

      {isManager && snapshot.resolvedBlockers.length > 0 && (
        <WorkLifecycleResolvedBlockers snapshot={snapshot} openDialog={openDialog} />
      )}
      {!next && (tab ? <div hidden={tab !== 'order'}>{history}</div> : history)}
      {unmetDependencies > 0 && (
        <p className="flex items-center gap-2 text-sm text-warning-text">
          <LockKeyhole className="size-4 shrink-0" />
          {unmetDependencies} offene Voraussetzung(en) beeinflussen die nächste Änderung.
        </p>
      )}
      {next && history}
    </StaleRegion>
  );
  return lifecycleParts(props, lifecycle, next);
}
function lifecycleParts(
  props: WorkLifecycleCardSectionsProps,
  lifecycle: ReactElement,
  next: ReturnType<typeof officeWorkStep> | null,
) {
  const promotedAction = props.view.isStale ? undefined : next?.actionId;
  if (props.office?.projectSteps && next)
    return {
      overview: (
        <StaleRegion stale={props.view.isStale} onRetry={props.view.replace}>
          {next.panel}
        </StaleRegion>
      ),
      controls: lifecycle,
      promotedAction,
    };
  return {
    overview: (
      <>
        {lifecycle}
        {props.office?.jobSteps?.handover?.summary(promotedAction === 'handover')}
      </>
    ),
  };
}
