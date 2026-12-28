'use client';

import { FieldNext, FieldNoticeSlot, useFieldTab } from '@/components/shared/field-record-slots';
import { Check, ParkingCircle } from 'lucide-react';
import { useContext, useState } from 'react';
import { createPortal } from 'react-dom';

import { useClockState } from '@/components/clock-state-context';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import type { LiveClockState } from '@/lib/time-tracking/types';
import {
  isTerminalWorkExecutionState,
  workTransitionActionLabel,
  type WorkBlocker,
  type WorkExecutionState,
  type WorkLifecycleSnapshot,
} from '@/lib/work-lifecycle/types';
import { WorkLifecycleCompletionGateList } from './work-lifecycle-completion-gate-list';
import { failingCompletionGates, runningClockOwner } from './work-lifecycle-completion-gates';
import type { WorkLifecycleDialogOpener } from './work-lifecycle-dialog-state';

type WorkLifecycleTransitionActionsProps = {
  snapshot: WorkLifecycleSnapshot;
  /** The steps the server accepts from this state for this role (`getAllowedWorkTransitions`). */
  transitions: readonly WorkExecutionState[];
  isManager: boolean;
  fieldMode: boolean;
  hasPendingDispatch: boolean;
  canStart: boolean;
  parking: WorkBlocker | undefined;
  pendingState: WorkExecutionState | null;
  openDialog: WorkLifecycleDialogOpener;
  /** Completes execution without the dialog; resolves with the refusal sentence or null. */
  completeExecution: () => Promise<string | null>;
  /** Reads the card's snapshot again. */
  refresh: () => Promise<void>;
};

type FieldTransitionActionsProps = Omit<WorkLifecycleTransitionActionsProps, 'fieldMode'>;

const START_BLOCKED_REASON_ID = 'field-start-blocked-reason';
const COMPLETION_BLOCKED_REASON_ID = 'field-completion-blocked-reason';

/** The manager's project override reset and parking. */
function ManagerTransitionActions({
  snapshot,
  parking,
  openDialog,
}: Pick<WorkLifecycleTransitionActionsProps, 'snapshot' | 'parking' | 'openDialog'>) {
  return (
    <>
      {snapshot.targetType === 'project' && !snapshot.isLegacy && (
        <Button type="button" size="sm" variant="outline" {...openDialog({ type: 'clear-project-override' })}>
          Automatisch ableiten
        </Button>
      )}
      {!parking && !isTerminalWorkExecutionState(snapshot.executionState) && (
        <Button type="button" size="sm" variant="outline" {...openDialog({ type: 'parking' })}>
          <ParkingCircle className="size-4" />
          Parken
        </Button>
      )}
    </>
  );
}

/**
 * One button per allowed step. Each button names its step; the state itself
 * is the badge in the card header. Cancelling is reversible, so it is an
 * outline action too.
 */
/*
 * A plain function, not a component: the card re-renders on every snapshot,
 * and one more component layer costs a render per commit (lab componentRenders).
 */
function transitionButtons({
  snapshot,
  transitions,
  pendingState,
  openDialog,
  primaryTransition,
  size,
  blockedReasonId,
  visit,
}: Pick<WorkLifecycleTransitionActionsProps, 'snapshot' | 'transitions' | 'pendingState' | 'openDialog'> & {
  visit?: boolean;
  primaryTransition: WorkExecutionState | null;
  size: 'default' | 'sm';
  /** The id of the text that says why a step waits, or undefined when it may proceed. */
  blockedReasonId: (state: WorkExecutionState) => string | undefined;
}) {
  // The next action stands first, where the thumb and the eye land.
  const ordered = transitions.toSorted(
    (a, b) => Number(b === primaryTransition) - Number(a === primaryTransition),
  );
  return ordered.map((state) => {
    const reasonId = blockedReasonId(state);
    const isPrimary = state === primaryTransition;
    const action = (
      <Button
        key={state}
        data-testid={isPrimary ? 'field-primary-next-action' : undefined}
        type="button"
        size={isPrimary ? 'form-submit' : size}
        variant={isPrimary ? 'default' : 'outline'}
        disabled={reasonId !== undefined || pendingState !== null}
        aria-describedby={reasonId}
        {...openDialog({ type: 'transition', state })}
      >
        {visit && state === 'execution_complete' ? (
          <>
            <Check aria-hidden />
            Einsatz abschließen
          </>
        ) : (
          workTransitionActionLabel(snapshot.executionState, state)
        )}
      </Button>
    );
    return isPrimary ? <FieldNext key={state}>{action}</FieldNext> : action;
  });
}

/**
 * Which field steps wait and why, the one primary next action, and whether
 * ending the worker's own time is all that completion still needs.
 */
function fieldTransitionRules({
  snapshot,
  transitions,
  hasPendingDispatch,
  canStart,
  clock,
}: Pick<
  WorkLifecycleTransitionActionsProps,
  'snapshot' | 'transitions' | 'hasPendingDispatch' | 'canStart'
> & { clock: LiveClockState | null }) {
  const failingGates = failingCompletionGates(snapshot.gates);
  const clockOwner = runningClockOwner({
    activeJobClocks: snapshot.gates.activeJobClocks,
    clock,
    jobId: snapshot.targetId,
  });
  const startBlocked = transitions.includes('in_progress') && !canStart;
  const completionBlocked = transitions.includes('execution_complete') && failingGates.length > 0;
  const blockedReasonId = (state: WorkExecutionState): string | undefined =>
    state === 'in_progress' && startBlocked
      ? START_BLOCKED_REASON_ID
      : state === 'execution_complete' && completionBlocked
        ? COMPLETION_BLOCKED_REASON_ID
        : undefined;
  const primaryCandidate: WorkExecutionState | null =
    snapshot.executionState === 'not_started' || snapshot.executionState === 'interrupted'
      ? 'in_progress'
      : snapshot.executionState === 'in_progress'
        ? 'execution_complete'
        : null;
  const primaryTransition =
    !hasPendingDispatch &&
    primaryCandidate &&
    transitions.includes(primaryCandidate) &&
    !blockedReasonId(primaryCandidate)
      ? primaryCandidate
      : null;
  // Ending the worker's own time is the only open point: that one click is the next action.
  const clockEndCompletes = completionBlocked && failingGates.length === 1 && clockOwner === 'own';
  const showOpenPointsLink =
    !hasPendingDispatch && transitions.length > 0 && primaryTransition === null && !clockEndCompletes;
  return {
    failingGates,
    clockOwner,
    startBlocked,
    completionBlocked,
    blockedReasonId,
    primaryTransition,
    clockEndCompletes,
    showOpenPointsLink,
  };
}

/**
 * The field worker's steps: one primary next action, and under the buttons
 * what a waiting step needs. A waiting completion names each failing gate
 * with the step that clears it.
 */
export function FieldTransitionActions({
  snapshot,
  transitions,
  isManager,
  hasPendingDispatch,
  canStart,
  parking,
  pendingState,
  openDialog,
  completeExecution,
  refresh,
}: FieldTransitionActionsProps) {
  const tab = useFieldTab();
  const notice = useContext(FieldNoticeSlot);
  const visit = tab !== null;
  const { state: clock, isReady: clockKnown } = useClockState();
  // Lives here, not in the gate row: once the time ended, the row may leave
  // with the next snapshot while a completion refusal still needs showing.
  const [clockStepRefusal, setClockStepRefusal] = useState<string | null>(null);
  const rules = fieldTransitionRules({
    snapshot,
    transitions,
    hasPendingDispatch,
    canStart,
    clock: clockKnown ? clock : null,
  });

  const clockEndIsPrimary = rules.clockEndCompletes && !hasPendingDispatch;

  const steps = (
    <div key="steps" className="flex flex-wrap gap-2">
      {rules.showOpenPointsLink && (
        <FieldNext>
          <Button asChild size="form-submit" data-testid="field-primary-next-action">
            <a href={rules.completionBlocked ? `#${COMPLETION_BLOCKED_REASON_ID}` : '#offene-punkte'}>
              Offene Punkte prüfen
            </a>
          </Button>
        </FieldNext>
      )}
      {transitionButtons({
        visit,
        snapshot,
        transitions,
        pendingState,
        openDialog,
        primaryTransition: rules.primaryTransition,
        size: 'default',
        blockedReasonId: rules.blockedReasonId,
      })}
      {isManager && (
        <ManagerTransitionActions snapshot={snapshot} parking={parking} openDialog={openDialog} />
      )}
    </div>
  );
  const openGates = rules.completionBlocked && (
    <WorkLifecycleCompletionGateList
      key="open-gates"
      id={COMPLETION_BLOCKED_REASON_ID}
      gates={rules.failingGates}
      clockOwner={rules.clockOwner}
      clockEndCompletes={rules.clockEndCompletes}
      clockEndIsPrimary={clockEndIsPrimary}
      completeExecution={completeExecution}
      refreshGates={refresh}
      onRefusal={setClockStepRefusal}
    />
  );

  const message = clockStepRefusal && <ErrorText key="refusal">{clockStepRefusal}</ErrorText>;
  // The dock can end the clock even while the gate list is on a hidden tab.
  const refusal = message && notice && tab !== 'work' ? createPortal(message, notice, 'refusal') : message;
  return (
    <>
      {/* The keys keep the running clock step while the actions change places. */}
      {clockEndIsPrimary ? [openGates, refusal, steps] : [steps, openGates, refusal]}
      {rules.startBlocked && (
        <p id={START_BLOCKED_REASON_ID} className="text-sm text-muted-foreground">
          Kläre zuerst die angezeigten offenen Punkte.
        </p>
      )}
    </>
  );
}

/** The manager's and office's state-change buttons of the card; the field work pack uses `FieldTransitionActions`. */
export function WorkLifecycleTransitionActions({
  snapshot,
  transitions,
  isManager,
  parking,
  pendingState,
  openDialog,
}: Pick<
  WorkLifecycleTransitionActionsProps,
  'snapshot' | 'transitions' | 'isManager' | 'parking' | 'pendingState' | 'openDialog'
>) {
  return (
    <div className="flex flex-wrap gap-2">
      {transitionButtons({
        snapshot,
        transitions,
        pendingState,
        openDialog,
        primaryTransition: null,
        size: 'sm',
        blockedReasonId: () => undefined,
      })}
      {isManager && (
        <ManagerTransitionActions snapshot={snapshot} parking={parking} openDialog={openDialog} />
      )}
    </div>
  );
}
