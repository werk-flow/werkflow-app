'use client';

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';

import { useFieldTab } from '@/components/shared/field-record-slots';
import { useLiveView } from '@/hooks/use-live-view';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useBanner } from '@/components/ui/banner';
import { cardProps } from '@/components/ui/card';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { SectionError } from '@/components/ui/section-error';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { isFieldWorkPackReadOnly } from '@/lib/jobs/field-work-pack';
import { loadDocument } from '@/lib/navigation/document-load';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { readInBackground } from '@/lib/data/background-read-client';
import { transitionWorkExecution } from '@/lib/work-lifecycle/actions';
import {
  getAllowedWorkTransitions,
  workNextStep,
  type WorkExecutionState,
  type WorkLifecycleSnapshot,
} from '@/lib/work-lifecycle/types';
import type { WorkLifecycleCardDialogsProps } from './work-lifecycle-card-dialogs';
import { workLifecycleCardSections, WorkLifecycleRemoteUpdateHint } from './work-lifecycle-card-sections';
import {
  workLifecycleDialogKey,
  type WorkLifecycleDialogOpener,
  type WorkLifecycleDialogState,
  type WorkTransitionInput,
} from './work-lifecycle-dialog-state';
import { workLifecycleErrorMessage } from './work-lifecycle-messages';
import { officeHistory } from './work-lifecycle-gates-history';
import { StaleRegion } from '@/components/shared/stale-region';
import { workLifecycleStatusHeader, workStatusBadges } from './work-lifecycle-status';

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
  projectSteps?: import('./work-lifecycle-office').ProjectSteps;
  jobSteps?: import('./work-lifecycle-office').JobSteps | undefined;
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
 * arrives under it records that dialog for the in-card hint.
 */
function useWorkLifecycleLiveView({
  initialSnapshot,
  shownDialog,
  setRemoteUpdateDialog,
  onAnswer,
}: {
  initialSnapshot: WorkLifecycleSnapshot | null;
  shownDialog: WorkLifecycleDialogState | null;
  setRemoteUpdateDialog: (dialog: WorkLifecycleDialogState | null) => void;
  /** Runs as a read's answer commits, with its snapshot unless it failed. */
  onAnswer: (snapshot: WorkLifecycleSnapshot | null, onlyEvents: boolean) => void;
}) {
  return useLiveView<WorkLifecycleSnapshot>({
    tables: [
      'jobs',
      ...(initialSnapshot?.targetType === 'project' ? ['projects' as const] : []),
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
    resetKey: initialSnapshot && `${initialSnapshot.targetType}:${initialSnapshot.targetId}`,
    // The card's ReasonDialog flows suspend reads; the in-card hint offers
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
  dialog,
  setRemoteUpdateDialog,
}: {
  initialSnapshot: WorkLifecycleSnapshot | null;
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
    shownDialog,
    setRemoteUpdateDialog,
    onAnswer: (answer, onlyEvents) => {
      const shown = shownRef.current;
      if (!onlyEvents || !shown) {
        setHeld(null);
        return;
      }
      if (!answer) return;
      setHeld(shown);
      if (
        answer.executionVersion !== shown.snapshot.executionVersion ||
        answer.executionState !== shown.snapshot.executionState
      )
        setRemoteUpdateDialog(shown.dialog);
    },
  });
  // A retry can supply the first snapshot after the view mounted without data.
  if (initialSnapshot && !view.data) view.setData(() => initialSnapshot);
  const confirmedSnapshot = held !== null && held.dialog === dialog ? held.snapshot : (view.data ?? null);
  useLayoutEffect(() => {
    shownRef.current = shownDialog &&
      confirmedSnapshot && { dialog: shownDialog, snapshot: confirmedSnapshot };
  });
  /** An own save's echo builds on the newest answer, so it ends the hold. */
  const setSnapshot: typeof view.setData = (updater) => {
    setHeld(null);
    view.setData(updater);
  };
  return { view, confirmedSnapshot, setSnapshot };
}

/** The live snapshot, the open dialog, the optimistic execution state and the writes that follow them. */
function useWorkLifecycleCardState({
  initialSnapshot,
  fieldMode,
}: Pick<WorkLifecycleCardProps, 'initialSnapshot'> & { fieldMode: boolean }) {
  const [dialog, setDialog] = useState<WorkLifecycleDialogState | null>(null);
  // Holds the dialog the remote change arrived under: identity comparison
  // hides the hint automatically once that dialog closes (the queued
  // catch-up read runs then anyway), with no state cleanup effect.
  const [remoteUpdateDialog, setRemoteUpdateDialog] = useState<WorkLifecycleDialogState | null>(null);
  const { showBanner } = useBanner();
  const rowBusy = useBusyIds();
  const { view, confirmedSnapshot, setSnapshot } = useShownWorkLifecycle({
    initialSnapshot,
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
      const result = await transitionWorkExecution({
        targetType: confirmedSnapshot.targetType,
        targetId: confirmedSnapshot.targetId,
        expectedVersion: confirmedSnapshot.executionVersion,
        ...input,
      }).catch(() => null);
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
    setRemoteUpdateDialog,
    rowBusy,
    view,
    pendingState,
    confirmedSnapshot,
    snapshot,
    setSnapshot,
    refresh,
    showRemoteUpdateHint,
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

export function WorkLifecycleCard({
  initialSnapshot,
  targetLabel,
  isManager,
  fieldMode = false,
  hasPendingDispatch = false,
  readOnly = false,
  jobSteps,
  projectSteps,
}: WorkLifecycleCardProps): ReactElement {
  const state = useWorkLifecycleCardState({ initialSnapshot, fieldMode });
  const tab = useFieldTab();
  const failure = initialSnapshot ? null : <WorkLifecycleLoadError />;
  if (!state) {
    const overview = <WorkLifecycleLoadError />;
    return (projectSteps ?? jobSteps)?.record?.({ overview }) ?? overview;
  }
  const { setRemoteUpdateDialog, view, pendingState, snapshot } = state;
  const summary = workLifecycleCardSummary(snapshot, isManager);
  const { parking, blockingCount, canStart, nextAction } = summary;
  const header = { snapshot, pendingState, nextAction: nextAction.label, canStart, parking, blockingCount };
  const office = isManager && !fieldMode && !readOnly && (snapshot.targetType === 'job' || !!projectSteps);

  const parts = workLifecycleCardSections(
    {
      failure,
      office: office ? { step: nextAction, jobSteps, projectSteps, blockingCount } : null,
      ...state,
      transitions: getAllowedWorkTransitions(snapshot.executionState, isManager),
      isManager,
      fieldMode,
      hasPendingDispatch,
      readOnly,
      ...summary,
      ownOwnerId: isManager ? null : snapshot.ownOwnerId,
      completeExecution: () => state.transition({ toState: 'execution_complete', overrideGates: false }),
    },
    tab,
  );
  const lifecycleProps = {
    'data-testid': 'work-lifecycle-card',
    ...CARD_DIALOG_INTENT,
    ...unconfirmedMarker(pendingState !== null),
  };
  const overview = (
    <section
      {...(fieldMode || office ? { className: 'flex flex-col gap-4' } : cardProps('gap-4 p-4'))}
      id="arbeitsstand"
      {...lifecycleProps}
    >
      {!failure && !office && workLifecycleStatusHeader(header)}
      {!failure && state.showRemoteUpdateHint && (
        <WorkLifecycleRemoteUpdateHint
          view={view}
          onRefresh={() => {
            setRemoteUpdateDialog(null);
            void view.replace();
          }}
        />
      )}
      {parts.overview}
      <lazyCardDialogs.Dialog {...state} {...state.dialogOpen} {...{ failure, targetLabel, isManager }} />
    </section>
  );
  if (projectSteps)
    return projectSteps.record({
      overview,
      ...(parts.controls && {
        controls: <div {...lifecycleProps}>{parts.controls}</div>,
        ...(parts.promotedAction && { promotedAction: parts.promotedAction }),
      }),
      ...(!failure && { history: recordHistory(state) }),
    });
  if (!jobSteps?.record) return overview;
  if (failure) return jobSteps.record({ overview });
  const badges = workStatusBadges({ ...header, record: { status: jobSteps.status, pendingState } });
  return jobSteps.record(recordParts(overview, state, badges));
}

/** One live read owns the record's header, next action and history, including on the server. */
function recordParts(
  overview: ReactElement,
  state: NonNullable<ReturnType<typeof useWorkLifecycleCardState>>,
  badges: ReactElement,
) {
  const { pendingState, view } = state;
  return {
    overview,
    status: (
      <StaleRegion stale={view.isStale} onRetry={view.replace} notice={null}>
        <div data-job-state="" {...unconfirmedMarker(pendingState !== null)}>
          {badges}
        </div>
      </StaleRegion>
    ),
    history: recordHistory(state),
  };
}
function recordHistory({ snapshot, view }: NonNullable<ReturnType<typeof useWorkLifecycleCardState>>) {
  return (
    <StaleRegion stale={view.isStale} onRetry={view.replace}>
      {officeHistory(snapshot)}
    </StaleRegion>
  );
}
