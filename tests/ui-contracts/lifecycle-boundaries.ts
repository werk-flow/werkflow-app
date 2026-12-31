import type { JobDispatchDetails } from '@/components/auftraege/job-detail/job-dispatch-details';
import type { ActionResult } from '@/lib/action-result';
import type { WorkEntityOption, WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';
import type { AuthUrlFixtureName } from './auth-url-boundaries';
import type { FeedbackFixtureName } from './feedback-boundaries';
import type { RecordExample } from './invoice-record-boundaries';
import type { CheckoutFixtureName } from './organization-checkout-boundaries';

type LifecycleActions = typeof import('@/lib/work-lifecycle/actions');

export const ROUTE_REFRESH_EVENT = 'ui-contract:route-refresh';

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
    uiContractFixture:
      | 'planning-options'
      | 'presentation'
      | 'interaction-registry'
      | 'list-drafts'
      | 'focus'
      | 'return-focus'
      | 'return-focus-month'
      | 'foundation'
      | 'drift-measures'
      | 'drift-layouts'
      | 'comparison'
      | 'chat-page'
      | 'entry-form'
      | 'form-page'
      | 'section'
      | 'selection'
      | 'selection-limit'
      | 'list-page'
      | 'service-case-list'
      | 'equipment-list'
      | 'form-read'
      | 'default'
      | 'dialog-pending'
      | 'lifecycle'
      | 'lifecycle-field'
      | 'forgiving-field'
      | 'photo-viewer'
      | 'table-columns'
      | 'approvals'
      | 'approvals-earlier-role'
      | 'wait-line'
      | 'personnel'
      | 'join-requests'
      | 'onboarding'
      | 'member-role'
      | 'own-personnel'
      | 'aufgaben'
      | 'task-sections'
      | 'office-start'
      | 'owner-start'
      | 'task-sections-anchor'
      | 'calendar'
      | 'options'
      | 'list-navigation'
      | 'other-list-toolbars'
      | 'job-list-filters'
      | 'document-rows'
      | 'document-drop-targets'
      | 'document-work-context'
      | 'document-search'
      | 'document-links'
      | 'document-archive'
      | 'document-viewer'
      | 'document-upload'
      | 'document-version-upload'
      | 'job-files'
      | 'office-files'
      | 'project-files'
      | 'calendar-board'
      | 'calendar-day'
      | 'calendar-day-loading'
      | 'calendar-month'
      | 'calendar-park'
      | 'organization'
      | 'organization-export'
      | 'company-profile'
      | 'company-letterhead'
      | 'today-refresh'
      | 'draft-landing'
      | 'today-refresh-switch'
      | 'today-refresh-profile'
      | 'today-refresh-fallback'
      | 'offline-today'
      | 'offline-retry'
      | 'worker-start'
      | 'ki-chat'
      | 'ki-panel'
      | 'ki-loading'
      | 'offline-clock'
      | 'unsent-time-landing'
      | 'work-templates'
      | 'work-templates-switch'
      | 'work-handover'
      | 'edit-job'
      | 'sidebar'
      | 'sidebar-fit'
      | 'app-shell-skeleton'
      | 'lazy-dialog'
      | 'warning-download'
      | 'lazy-sections'
      | 'clock'
      | 'clock-overview'
      | 'entry-history-admin'
      | 'entry-history-buero'
      | 'entry-history-pending'
      | 'entry-history-final-break'
      | 'entry-history-refresh'
      | 'entry-history-employee'
      | 'break-rule-week'
      | 'live-view'
      | 'route-refresh'
      | 'office-job-refresh'
      | 'office-job-page'
      | 'office-job-transition'
      | 'live-read-cause'
      | 'offer-work-link'
      | 'customer'
      | 'customer-create'
      | 'customer-work'
      | 'employee-work'
      | 'customer-menu-edit'
      | 'customer-communication'
      | 'request-capture'
      | 'request-attach'
      | 'request-record'
      | 'global-search'
      | 'billing-parties'
      | 'sickness-record'
      | 'sickness-sections'
      | 'own-vacation'
      | 'absence-picker'
      | 'schedule-parked-picker'
      | 'problem-report'
      | 'own-problem-reports'
      | 'support-triage'
      | 'support-queue'
      | 'accounting-months'
      | 'incoming-record'
      | 'incoming-invoices'
      | 'open-items'
      | 'support-filing'
      | 'inventory-refresh'
      | 'inventory-unit'
      | 'inventory-record-loading'
      | 'inventory-stock-count'
      | 'inventory-employee-stock'
      | 'inventory-employee-loading'
      | 'inventory-goods-receipt'
      | 'article-terms'
      | 'inventory-import'
      | 'wholesaler-import'
      | 'omd-refresh'
      | 'ids-shop'
      | 'ids-basket-takeover'
      | 'ids-basket-omd'
      | 'supplier-catalog'
      | 'inventory-movements'
      | 'leistungen'
      | 'leistungen-packages'
      | 'textbausteine'
      | 'automation-case'
      | 'automations'
      | 'customer-photos'
      | 'customer-conditions'
      | 'customer-conditions-section'
      | 'customer-payment-terms'
      | 'billing-review'
      | 'work-invoice-from-remaining'
      | 'charging-basis'
      | 'offers'
      | 'offer-list'
      | 'invoice-editor'
      | 'invoice-settings'
      | 'invoice-list'
      | 'invoice-release'
      | `invoice-record-${RecordExample}`
      | 'invoice-deliveries-issued'
      | 'invoice-deliveries-cancelled'
      | 'invoice-deliveries-retry'
      | 'invoice-deliveries-stale-retry'
      | 'maintenance-billing'
      | 'maintenance-billing-invoiced'
      | 'maintenance-billing-access'
      | 'maintenance-billing-workspace-error'
      | 'maintenance-due-action'
      | 'maintenance-follow-up'
      | 'maintenance-create'
      | 'maintenance-settings'
      | 'profile-settings'
      | 'time-settings'
      | 'personnel-settings'
      | 'service-report-delivery'
      | 'offer-delivery'
      | 'site-access-review'
      | 'site-access-proposal'
      | AuthUrlFixtureName
      | CheckoutFixtureName
      | FeedbackFixtureName;
    uiContractLifecycle: LifecycleBoundaryState;
    /** Snapshot facts a spec sets before the bundle loads, so the card mounts with them. */
    uiContractLifecycleSeed?: Partial<WorkLifecycleSnapshot>;
  }
}

export function initializeLifecycleBoundary(): void {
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

export async function readPredecessorsContract(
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
    // Playwright also imports ROUTE_REFRESH_EVENT in Node, where the write gate has no window.
    const { holdWrite } = await import('./held-write-boundary');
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
