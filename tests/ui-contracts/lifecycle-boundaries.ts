import type { JobDispatchDetails } from '@/components/auftraege/job-detail/job-dispatch-details';
import type { ActionResult } from '@/lib/action-result';
import type { WorkEntityOption, WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import { answerReads } from './background-read-boundaries';
import { holdWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

type LifecycleActions = typeof import('@/lib/work-lifecycle/actions');

type LifecycleBoundaryState = {
  snapshot: WorkLifecycleSnapshot;
  rejectTransition: boolean;
  transitions: number;
  /** Resolves when the snapshot reads that start meanwhile may answer. */
  readsHeld?: Promise<void>;
  /** The dependency dialog's choice reads, as `<type>:<query>`. */
  predecessorReads: string[];
  /** Resolves when the choice reads that start meanwhile may answer. */
  predecessorsHeld?: Promise<void>;
  failPredecessors?: boolean;
  failDispatch?: boolean;
  failSnapshot?: boolean;
};

declare global {
  interface Window {
    /** The planted fault of the drift-measures fixture (drift-fixture.tsx). */
    uiContractDriftFault?: string | undefined;
    /** Whether the drift-measures fixture renders its page as a converted one, inside its page part. */
    uiContractDriftConverted?: boolean;
    /** The page, planted fault and selection of the drift-layouts fixture (drift-layout-fixture.tsx). */
    uiContractDriftLayout?: {
      page: import('./drift-layout-fixture').LayoutPage;
      example?: import('./foundation-record').RecordExample;
      fault?: string;
      selected?: boolean;
    };
    uiContractFixture: string;
    uiContractLifecycle: LifecycleBoundaryState;
    /** Snapshot facts a spec sets before the bundle loads, so the card mounts with them. */
    uiContractLifecycleSeed?: Partial<WorkLifecycleSnapshot>;
  }
}

function initializeLifecycleBoundary(): void {
  window.uiContractLifecycle = {
    rejectTransition: false,
    transitions: 0,
    predecessorReads: [],
    snapshot: {
      targetType: 'job',
      targetId: 'contract-job',
      executionState: 'not_started',
      executionVersion: 0,
      isLegacy: false,
      isPlanned: true,
      gates: {
        incompleteRequiredInstructions: 0,
        reopenedInstructionPredecessors: 0,
        incompleteInstructionEvidence: 0,
        openBlockers: 0,
        openStartDependencies: 0,
        openCompletionDependencies: 0,
        activeJobClocks: 0,
        incompleteProjectChildren: 0,
        measurementArtifacts: 0,
        openDefects: 0,
        pendingFormalApprovals: 0,
        requiredCustomerDecisions: 0,
        requiredSignatures: 0,
        artifactFacts: [],
        notAssessable: [],
      },
      blockers: [],
      resolvedBlockers: [],
      dependencies: [],
      history: [],
      readiness: null,
      readinessLoadFailed: false,
      ownOwnerId: null,
      ownerOptions: [],
      ...window.uiContractLifecycleSeed,
    },
  };
}

/** No events or synthetic catch-up: local success must reconcile its owner. */
export function useRealtimeSubscribe(): null {
  return null;
}

export async function getWorkLifecycleSnapshot(): Promise<ActionResult<{ snapshot: WorkLifecycleSnapshot }>> {
  window.uiContractServices.navigation.push('read-work-lifecycle');
  await window.uiContractLifecycle.readsHeld;
  if (window.uiContractLifecycle.failSnapshot) return { success: false, error: 'load_failed' };
  return {
    success: true,
    snapshot: structuredClone(window.uiContractLifecycle.snapshot),
  };
}

const PREDECESSORS: Record<string, WorkEntityOption[]> = {
  'job:': [
    { value: 'job-1', label: 'AUF-2026-1 · Heizung warten' },
    { value: 'job-2', label: 'AUF-2026-2 · Bad sanieren' },
  ],
  'job:Lüftung': [{ value: 'job-90', label: 'AUF-2026-90 · Lüftung einbauen' }],
  'project:': [{ value: 'project-1', label: 'PRJ-2026-1 · Neubau Süd' }],
};

async function readPredecessorsContract(
  input: unknown,
): Promise<ActionResult<{ options: WorkEntityOption[] }>> {
  if (!input || typeof input !== 'object' || !('type' in input) || !('query' in input))
    throw new Error('A predecessor read names its kind and query.');
  const read = `${String(input.type)}:${String(input.query)}`;
  const state = window.uiContractLifecycle;
  state.predecessorReads.push(read);
  await state.predecessorsHeld;
  if (state.failPredecessors) return { success: false, error: 'work_options_load_failed' };
  return { success: true, options: PREDECESSORS[read] ?? [] };
}

export async function transitionWorkExecution(
  input: Parameters<LifecycleActions['transitionWorkExecution']>[0],
): ReturnType<LifecycleActions['transitionWorkExecution']> {
  const state = window.uiContractLifecycle;
  const held = window.uiContractFixture === 'office-job-transition';
  if (held) {
    const error = await holdWrite('transitionWorkExecution', input);
    if (error) return { success: false, error };
  }
  if (state.rejectTransition) return { success: false, error: 'work_transition_not_authorized' };
  if (
    input.targetType !== state.snapshot.targetType ||
    input.targetId !== state.snapshot.targetId ||
    input.expectedVersion !== state.snapshot.executionVersion
  ) {
    return { success: false, error: 'work_transition_stale_version' };
  }
  state.transitions += 1;
  state.snapshot = {
    ...state.snapshot,
    executionState: input.toState,
    executionVersion: state.snapshot.executionVersion + 1,
  };
  // The real action revalidates (revalidateWork), so its response renders the
  // route; the stub delivers that render. No Realtime event: it can be absent.
  window.uiContractServices.navigation.push('action-render');
  // The held case lets the test commit the new route props after the action settles.
  if (!held) window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  return {
    success: true,
    jobUpdatedAt: '2026-10-04T08:00:00.123456+00:00',
    transition: {
      event_id: 'contract-transition',
      execution_state: state.snapshot.executionState,
      execution_version: state.snapshot.executionVersion,
      gate_fingerprint: 'contract-gates',
      gate_snapshot: {},
    },
  };
}

async function unexpectedLifecycleAction(): Promise<never> {
  throw new Error('Unexpected lifecycle operation in isolated UI contracts.');
}

export const clearProjectWorkExecutionOverride = unexpectedLifecycleAction;
export const linkWorkDependencyArtifactApproval = unexpectedLifecycleAction;
export const parkWorkTarget = unexpectedLifecycleAction;
export const removeWorkDependency = unexpectedLifecycleAction;
export const reopenWorkBlocker = unexpectedLifecycleAction;
export const saveWorkBlocker = unexpectedLifecycleAction;
export const saveWorkDependency = unexpectedLifecycleAction;
export const searchWorkPredecessors = unexpectedLifecycleAction;
export const setDeclaredWorkDependencyState = unexpectedLifecycleAction;
export const setWorkBlockerResolved = unexpectedLifecycleAction;
export const unparkWorkTarget = unexpectedLifecycleAction;

export function contractDispatchCards(): JobDispatchDetails[] {
  const visit: JobDispatchDetails = {
    dispatchId: 'visit',
    revisionNumber: 1,
    startAt: null,
    endAt: null,
    startDate: '2001-01-05',
    locationText: null,
    note: null,
    committedToCustomer: false,
    committedWindowText: null,
    myState: 'ausstehend',
    myOpenChallengeReason: null,
  };
  const state = window.uiContractFieldTabs;
  if (!state) return [];
  switch (state) {
    case 'pending':
      return [visit];
    case 'changed':
      return [{ ...visit, revisionNumber: 2 }];
    case 'two-pending':
      return [visit, { ...visit, dispatchId: 'next-visit', startDate: '2001-01-06' }];
    case 'dispatch-error':
    case 'empty':
    case true:
      return [];
  }
}

initializeLifecycleBoundary();

answerReads({
  'job-dispatch-cards': async () => {
    window.uiContractServices.navigation.push('read-dispatch');
    await window.uiContractLifecycle.readsHeld;
    return window.uiContractLifecycle.failDispatch
      ? { success: false, error: 'load_failed' }
      : { success: true, cards: contractDispatchCards() };
  },
  'work-lifecycle-snapshot': () => getWorkLifecycleSnapshot(),
  'work-predecessor-search': (input) => readPredecessorsContract(input),
});
