'use client';

import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
} from 'react';
import { useRouter } from 'next/navigation';

import { useLiveView } from '@/hooks/use-live-view';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useBanner } from '@/components/ui/banner';
import { cardProps } from '@/components/ui/card';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { DEFAULT_STALE_NOTICE, type StaleRegion } from '@/components/shared/stale-region';
import { SectionError } from '@/components/ui/section-error';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { isFieldWorkPackReadOnly } from '@/lib/jobs/field-work-pack';
import { loadDocument } from '@/lib/navigation/document-load';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { readInBackground } from '@/lib/data/background-read-client';
import { ownWrites } from '@/lib/realtime/own-writes';
import { transitionWorkExecution } from '@/lib/work-lifecycle/actions';
import {
  getAllowedWorkTransitions,
  workNextStep,
  type WorkExecutionState,
  type WorkLifecycleSnapshot,
} from '@/lib/work-lifecycle/types';
import type { WorkLifecycleCardDialogsProps } from './work-lifecycle-card-dialogs';
import { WorkLifecycleCardSections } from './work-lifecycle-card-sections';
import {
  workLifecycleDialogKey,
  type WorkLifecycleDialogOpener,
  type WorkLifecycleDialogState,
  type WorkTransitionInput,
} from './work-lifecycle-dialog-state';
import type { JobSteps, OfficeWork } from './work-lifecycle-office';
import { workLifecycleErrorMessage } from './work-lifecycle-messages';
import { workLifecycleStatusHeader } from './work-lifecycle-status';

// Every dialog of the card saves through the server, and the field worker's job list prefetches
// the job page's code, so a static import put them into every field cold start
// (`lab.field.cold-start`). They download on the first intent inside the card: a pointer
// movement, a press or focus. A pointer enter is none: the card appears under the pointer
// that opened the page (`lab.office.job-open`).
const lazyCardDialogs = lazyDialog<
  WorkLifecycleCardDialogsProps & { open: boolean; onOpenChange: (open: boolean) => void }
>(() => import('./work-lifecycle-card-dialogs').then((mod) => mod.WorkLifecycleCardDialogs));

/**
 * The openers' props, whose button shows pending while its dialog downloads, and the open
 * state the lazy dialogs share.
 */
function useCardDialogsDownload(
  dialog: WorkLifecycleDialogState | null,
  setDialog: (dialog: WorkLifecycleDialogState | null) => void,
) {
  const waiting = lazyCardDialogs.useWaiting(dialog !== null);
  const waitingKey = waiting && dialog ? workLifecycleDialogKey(dialog) : null;
  const openDialog: WorkLifecycleDialogOpener = (next) => ({
    onClick: () => setDialog(next),
    pending: waitingKey === workLifecycleDialogKey(next),
  });
  const handleDialogOpenChange = useCallback(
    (open: boolean) => {
      if (!open) setDialog(null);
    },
    [setDialog],
  );
  return { openDialog, dialogOpen: { open: dialog !== null, onOpenChange: handleDialogOpenChange } };
}

const CARD_DIALOG_INTENT = {
  onPointerMove: lazyCardDialogs.preload,
  onPointerDown: lazyCardDialogs.preload,
  onFocusCapture: lazyCardDialogs.preload,
};

type WorkLifecycleCardProps = {
  initialSnapshot: WorkLifecycleSnapshot | null;
  targetLabel: string;
  isManager: boolean;
  fieldMode?: boolean;
  hasPendingDispatch?: boolean;
  readOnly?: boolean;
  /** The office job page's own parts and steps. */
  office?: { work: OfficeWork; jobSteps?: JobSteps } | undefined;
  /** The page's own read of this Arbeitsstand; `noticeAbove` where the page already shows its notice. */
  route?: Pick<ComponentProps<typeof StaleRegion>, 'stale' | 'onRetry'> & { noticeAbove: boolean };
};

export function WorkLifecycleLoadError(): ReactElement {
  const { refresh, isPending } = useRouterRefresh();
  return (
    <SectionError title="Arbeitsstand nicht verfügbar" onRetry={refresh} retryPending={isPending}>
      Auftrag oder Projekt bleiben sichtbar. Der Arbeitsstand konnte gerade nicht geladen werden und wird
      nicht als erfüllt angenommen.
    </SectionError>
  );
}

/**
 * The card's live snapshot. An open dialog suspends the reads; a change that
 * arrives under it records that dialog for the in-dialog hint.
 */
function useWorkLifecycleLiveView({
  initialSnapshot,
  visitId,
  shownDialog,
  setRemoteUpdateDialog,
  onAnswer,
}: {
  initialSnapshot: WorkLifecycleSnapshot | null;
  visitId: string;
  shownDialog: WorkLifecycleDialogState | null;
  setRemoteUpdateDialog: (dialog: WorkLifecycleDialogState | null) => void;
  /** Runs as a read's answer commits, with its snapshot unless it failed. */
  onAnswer: (snapshot: WorkLifecycleSnapshot | null, onlyEvents: boolean) => void;
}) {
  return useLiveView<WorkLifecycleSnapshot>({
    tables: [
      initialSnapshot?.targetType === 'job' ? 'jobs' : 'projects',
      'work_blockers',
      'work_dependencies',
      'job_instruction_items',
      'job_instruction_item_evidence_fulfillments',
      'time_entries',
      'time_sessions',
      'time_segments',
      'job_assignments',
      'planning_occurrence_assignments',
      'planning_occurrences',
      'job_capability_requirements',
      'employee_capabilities',
      'organization_capabilities',
      'job_material_lines',
      'inventory_stock_levels',
      // Readiness assesses the visit's people against these facts.
      'employee_records',
      'personnel_access_lifecycles',
      'vacation_requests',
      'sickness_reports',
      'work_schedules',
      'employment_conditions',
    ],
    read: async ({ signal, onlyEvents }) => {
      if (!initialSnapshot) return { ok: false };
      const result = await readInBackground(
        'work-lifecycle-snapshot',
        {
          targetType: initialSnapshot.targetType,
          targetId: initialSnapshot.targetId,
        },
        signal,
      );
      const onCommit = () => onAnswer(result.success ? result.snapshot : null, onlyEvents);
      return result.success ? { ok: true, data: result.snapshot, onCommit } : { ok: false, onCommit };
    },
    enabled: !!initialSnapshot,
    initialData: initialSnapshot ?? undefined,
    visitId,
    resetKey: initialSnapshot && `${initialSnapshot.targetType}:${initialSnapshot.targetId}`,
    // The card's ReasonDialog flows suspend reads; the in-dialog hint offers
    // an immediate refresh while typing continues.
    suspend: shownDialog !== null,
    eventFilter: () => {
      if (shownDialog) setRemoteUpdateDialog(shownDialog);
      return true;
    },
  });
}

/**
 * The snapshot the card and its dialog show. An event's read that started before
 * the dialog opened answers under it: the view keeps that answer, and both stay
 * on what they show until the dialog closes or a read somebody waits for (a
 * save, „Aktualisieren“) settles.
 */
function useShownWorkLifecycle({
  initialSnapshot,
  visitId,
  dialog,
  setRemoteUpdateDialog,
}: {
  initialSnapshot: WorkLifecycleSnapshot | null;
  visitId: string;
  dialog: WorkLifecycleDialogState | null;
  setRemoteUpdateDialog: (dialog: WorkLifecycleDialogState | null) => void;
}) {
  // A dialog that still downloads shows no form yet, so the card stays live until it mounts.
  const loaded = lazyCardDialogs.useLoaded();
  const shownDialog = loaded ? dialog : null;
  const [held, setHeld] = useState<{
    dialog: WorkLifecycleDialogState;
    snapshot: WorkLifecycleSnapshot;
  } | null>(null);
  // What the page shows when a read answers: the reader's own render is from before the dialog opened.
  const shownRef = useRef<typeof held>(null);
  const view = useWorkLifecycleLiveView({
    initialSnapshot,
    visitId,
    shownDialog,
    setRemoteUpdateDialog,
    onAnswer: (answer, onlyEvents) => {
      if (!answer) return;
      const shown = shownRef.current;
      if (!onlyEvents || !shown) {
        setHeld(null);
        return;
      }
      setHeld(shown);
      if (
        answer.executionVersion !== shown.snapshot.executionVersion ||
        answer.executionState !== shown.snapshot.executionState
      )
        setRemoteUpdateDialog(shown.dialog);
    },
  });
  const confirmedSnapshot = held !== null && held.dialog === dialog ? held.snapshot : (view.data ?? null);
  // The route reads the material lines once for its rows and for this readiness, so a refresh
  // brings both or fails both. Only an answer older than the view's own stays out.
  const [routeSnapshot, setRouteSnapshot] = useState(initialSnapshot);
  if (initialSnapshot && (initialSnapshot !== routeSnapshot || !view.data)) {
    setRouteSnapshot(initialSnapshot);
    if (!view.data || initialSnapshot.executionVersion >= view.data.executionVersion) {
      if (shownDialog && confirmedSnapshot) setHeld({ dialog: shownDialog, snapshot: confirmedSnapshot });
      view.setData(() => initialSnapshot);
    }
  }
  useLayoutEffect(() => {
    shownRef.current = shownDialog &&
      confirmedSnapshot && { dialog: shownDialog, snapshot: confirmedSnapshot };
  });
  /** An own save's echo builds on the newest answer, so it ends the hold. */
  const setSnapshot: typeof view.setData = (updater) => {
    setHeld(null);
    view.setData(updater);
  };
  function refreshDialog() {
    setRemoteUpdateDialog(null);
    return view.replace();
  }
  return { view, confirmedSnapshot, setSnapshot, refreshDialog };
}

/** The live snapshot, the open dialog, the optimistic execution state and the writes that follow them. */
function useWorkLifecycleCardState({
  initialSnapshot,
  visitId,
  fieldMode,
}: Pick<WorkLifecycleCardProps, 'initialSnapshot'> & { visitId: string; fieldMode: boolean }) {
  const [dialog, setDialog] = useState<WorkLifecycleDialogState | null>(null);
  // Holds the dialog the remote change arrived under: identity comparison
  // hides the hint automatically once that dialog closes (the queued
  // catch-up read runs then anyway), with no state cleanup effect.
  const [remoteUpdateDialog, setRemoteUpdateDialog] = useState<WorkLifecycleDialogState | null>(null);
  const { showBanner } = useBanner();
  const rowBusy = useBusyIds();
  const { view, confirmedSnapshot, setSnapshot, refreshDialog } = useShownWorkLifecycle({
    initialSnapshot,
    visitId,
    dialog,
    setRemoteUpdateDialog,
  });
  // The state the user just chose, shown until the server confirms or refuses it.
  const [pendingState, setPendingState] = useState<WorkExecutionState | null>(null);
  const controls = useCardDialogsDownload(dialog, setDialog);
  const owners = confirmedSnapshot?.ownerOptions;
  const ownerNames = useMemo(() => new Map(owners?.map((owner) => [owner.value, owner.label])), [owners]);
  if (!confirmedSnapshot) return null;
  const snapshot = pendingState ? { ...confirmedSnapshot, executionState: pendingState } : confirmedSnapshot;
  const refresh = view.refresh;
  const showRemoteUpdateHint = remoteUpdateDialog !== null && remoteUpdateDialog === dialog;

  const changed = async (message?: string, nextExecutionState?: WorkExecutionState) => {
    if (fieldMode && nextExecutionState && isFieldWorkPackReadOnly(nextExecutionState)) {
      // Full document load: a read-only state replaces the whole field work
      // pack, so the route renders anew and the flash parameter confirms it.
      const url = new URL(window.location.href);
      url.searchParams.set('field_transition', 'updated');
      loadDocument(url.toString());
      return;
    }
    // Header metadata and project summaries are owned by the route, not this
    // card's snapshot: every write here revalidates (revalidateWork), so its
    // response renders the route. The card reads its own snapshot.
    await refresh();
    if (message) showBanner({ variant: 'success', message });
  };
  const changedRow = async (rowId: string, message: string) => rowBusy.run(rowId, () => changed(message));
  const transition = async (input: WorkTransitionInput): Promise<string | null> => {
    view.invalidate();
    setPendingState(input.toState);
    try {
      const { targetType, targetId, executionVersion: expectedVersion } = confirmedSnapshot;
      const save = transitionWorkExecution({ targetType, targetId, expectedVersion, ...input });
      const tracked = targetType === 'job' ? ownWrites.track(save, { table: 'jobs', id: targetId }) : save;
      const result = await tracked.catch(() => null);
      if (!result?.success) {
        // The previous state returns with the reason; a version conflict also
        // loads the state another session wrote.
        if (!result || result.error.includes('stale_version')) await refresh();
        return workLifecycleErrorMessage(result?.error ?? '');
      }
      // The accepted state stays even when the read after it fails.
      setSnapshot(
        (current) =>
          current && {
            ...current,
            isLegacy: false,
            executionState: result.transition.execution_state,
            executionVersion: result.transition.execution_version,
          },
      );
      await changed('Arbeitsstand wurde aktualisiert.', input.toState);
      return null;
    } finally {
      setPendingState(null);
    }
  };

  return {
    ...controls,
    ownerNames,
    dialog,
    setDialog,
    rowBusy,
    view,
    pendingState,
    confirmedSnapshot,
    snapshot,
    setSnapshot,
    refresh,
    remoteUpdate: showRemoteUpdateHint ? refreshDialog : null,
    changed,
    changedRow,
    transition,
  };
}

/** The counts and readiness the card header and its actions read from one snapshot. */
function workLifecycleCardSummary(snapshot: WorkLifecycleSnapshot, isManager: boolean) {
  const parking = snapshot.blockers.find((blocker) => blocker.kind === 'parking');
  const blockingCount = snapshot.blockers.filter((blocker) => blocker.kind === 'blocker').length;
  const unmetDependencies = snapshot.dependencies.filter(
    (dependency) => !dependency.is_satisfied && dependency.effect !== 'warning',
  ).length;
  const canStart = !parking && blockingCount === 0 && snapshot.gates.openStartDependencies === 0;
  const nextAction = workNextStep(snapshot, isManager);
  return { parking, blockingCount, unmetDependencies, canStart, nextAction };
}

/**
 * A failed route read leaves the regions around the card outdated too, so one retry reads them all.
 * An unread check of the readiness is such a failure even while the snapshot itself arrived: the
 * material rows beside it come from the same read.
 */
function viewOnRoute<View extends { isStale: boolean; replace: () => Promise<void> }>(
  view: View,
  route: WorkLifecycleCardProps['route'],
): View & { staleNotice: string | null; retryReadiness: () => Promise<void> } {
  const retryRoute = route && (async () => void (await route.onRetry()));
  const retryReadiness = retryRoute ?? view.replace;
  if (!route?.stale || !retryRoute) return { ...view, staleNotice: DEFAULT_STALE_NOTICE, retryReadiness };
  return {
    ...view,
    isStale: true,
    replace: retryRoute,
    staleNotice: route.noticeAbove ? null : DEFAULT_STALE_NOTICE,
    retryReadiness,
  };
}

/** The router renders its readers on every navigation, so only this part reads it, never the whole card. */
export function WorkLifecycleCard(props: WorkLifecycleCardProps): ReactElement {
  const { bfcacheId } = useRouter();
  return <VisitedWorkLifecycleCard {...props} visitId={bfcacheId} />;
}

const VisitedWorkLifecycleCard = memo(function VisitedWorkLifecycleCard({
  initialSnapshot,
  visitId,
  targetLabel,
  isManager,
  fieldMode = false,
  hasPendingDispatch = false,
  readOnly = false,
  office,
  route,
}: WorkLifecycleCardProps & { visitId: string }): ReactElement {
  const state = useWorkLifecycleCardState({ initialSnapshot, visitId, fieldMode });
  const failure = initialSnapshot ? null : <WorkLifecycleLoadError />;
  if (!state)
    return office?.jobSteps?.record?.({ overview: <WorkLifecycleLoadError /> }) ?? <WorkLifecycleLoadError />;
  const { dialog, setDialog, rowBusy, pendingState, snapshot, refresh } = state;
  const view = viewOnRoute(state.view, route);
  const summary = workLifecycleCardSummary(snapshot, isManager);
  const { parking, blockingCount, unmetDependencies, canStart, nextAction } = summary;
  const header = { snapshot, pendingState, nextAction: nextAction.label, canStart, parking, blockingCount };
  const officeJob = isManager && snapshot.targetType === 'job' ? office : undefined;

  const ownOwnerId = isManager ? null : snapshot.ownOwnerId;
  const { openDialog, dialogOpen, ownerNames } = state;
  const overview = (
    <section
      {...(fieldMode || officeJob ? { className: 'flex flex-col gap-4' } : cardProps('gap-4 p-4'))}
      id="arbeitsstand"
      data-testid="work-lifecycle-card"
      {...unconfirmedMarker(pendingState !== null)}
      {...CARD_DIALOG_INTENT}
    >
      {!failure && !officeJob && workLifecycleStatusHeader(header)}
      <WorkLifecycleCardSections
        failure={failure}
        office={officeJob ? { ...officeJob, step: nextAction, blockingCount } : null}
        snapshot={snapshot}
        transitions={getAllowedWorkTransitions(snapshot.executionState, isManager)}
        view={view}
        refresh={refresh}
        isManager={isManager}
        fieldMode={fieldMode}
        hasPendingDispatch={hasPendingDispatch}
        readOnly={readOnly}
        canStart={canStart}
        parking={parking}
        unmetDependencies={unmetDependencies}
        pendingState={pendingState}
        ownerNames={ownerNames}
        ownOwnerId={ownOwnerId}
        rowBusy={rowBusy}
        openDialog={openDialog}
        completeExecution={() => state.transition({ toState: 'execution_complete', overrideGates: false })}
      />
      <lazyCardDialogs.Dialog
        {...dialogOpen}
        failure={
          failure ??
          (view.isStale ? <SectionError title="Arbeitsstand nicht verfügbar" onRetry={view.replace} /> : null)
        }
        remoteUpdate={state.remoteUpdate}
        dialog={dialog}
        setDialog={setDialog}
        snapshot={snapshot}
        confirmedSnapshot={state.confirmedSnapshot}
        targetLabel={targetLabel}
        isManager={isManager}
        changed={state.changed}
        changedRow={state.changedRow}
        setSnapshot={state.setSnapshot}
        transition={state.transition}
      />
    </section>
  );
  const jobSteps = officeJob?.jobSteps;
  if (!officeJob || !jobSteps?.record) return overview;
  if (failure) return jobSteps.record({ overview });
  return jobSteps.record(officeJob.work.recordParts(overview, header, view, jobSteps.status));
});
