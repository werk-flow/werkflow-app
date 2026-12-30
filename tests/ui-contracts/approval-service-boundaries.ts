// Isolated stand-in for `@/lib/vacation/actions`: the approval card's two reads
// and its decision write. A decision stays open until the spec answers it, so
// the contract can observe the surface between the click and the server.
import type { ClosedMonths } from '@/lib/time-accounts/closed-months-missing-absences';
import type { VacationRequest } from '@/lib/vacation/types';
import { answerReads } from './background-read-boundaries';

// The person's own section writes through its own stand-in.
export { createVacationRequest, withdrawVacationRequest } from './own-vacation-service-boundaries';

type VacationActions = typeof import('@/lib/vacation/actions');
type ApproverVacationRequest = import('@/lib/vacation/actions').ApproverVacationRequest;
type Transition = Awaited<ReturnType<VacationActions['decideVacationRequest']>>;

declare global {
  interface Window {
    failVacationRead?: boolean;
    uiContractApprovals: {
      pending: ApproverVacationRequest[];
      approved: ApproverVacationRequest[];
      /** The closed months the next decision misses; absent for a caller who may not learn them. */
      closedMonths?: ClosedMonths;
      /** Writes the server accepted. */
      decisions: number;
      /** Answers the open decision: accepted, or refused with this error code. */
      answer: ((refusal: string | null) => void) | null;
    };
  }
}

const request: VacationRequest = {
  id: 'contract-vacation',
  organizationId: 'contract-organization',
  employeeRecordId: '00000000-0000-4000-8000-000000000031',
  requestedBy: 'contract-user',
  startDate: '2026-11-02',
  endDate: '2026-11-06',
  dayPortion: 'full',
  status: 'pending',
  comment: null,
  decidedBy: null,
  decidedAt: null,
  decisionComment: null,
  cancelledBy: null,
  cancelledAt: null,
  cancellationReason: null,
  approvedDaysByYear: null,
  createdAt: '2026-10-01T08:00:00.000Z',
  updatedAt: '2026-10-01T08:00:00.000Z',
};

const pendingItem: ApproverVacationRequest = {
  request,
  personName: 'Bruno Beispiel',
  totalDays: 5,
  balance: { year: 2026, remainingDays: 9, entitlementDays: 27, takenDays: 18, pendingDays: 5 },
  hasAbsenceOverlap: false,
  assignedJobsInRange: [],
  hasEntitlement: true,
};

window.uiContractApprovals = {
  pending: [pendingItem],
  approved: [],
  closedMonths: [],
  decisions: 0,
  answer: null,
};

export function readApprovalContract(
  kind: 'pending-vacation-for-approver' | 'decidable-approved-vacation',
): { success: true; requests: ApproverVacationRequest[] } | { success: false; error: 'fetch_failed' } {
  if (window.failVacationRead) return { success: false, error: 'fetch_failed' };
  return {
    success: true,
    requests: structuredClone(
      kind === 'pending-vacation-for-approver'
        ? window.uiContractApprovals.pending
        : window.uiContractApprovals.approved,
    ),
  };
}

export async function decideVacationRequest(
  input: Parameters<VacationActions['decideVacationRequest']>[0],
): Promise<Transition> {
  const state = window.uiContractApprovals;
  const refusal = await new Promise<string | null>((resolve) => {
    state.answer = resolve;
  });
  state.answer = null;
  if (refusal) return { success: false, error: refusal };
  state.decisions += 1;
  const decided = state.pending.filter((item) => item.request.id === input.requestId);
  state.pending = state.pending.filter((item) => item.request.id !== input.requestId);
  if (input.decision !== 'approve') return transition('rejected');
  state.approved = decided.map((item) => ({ ...item, request: { ...item.request, status: 'approved' } }));
  return transition('approved');
}

function transition(status: VacationRequest['status']): Transition {
  const { closedMonths } = window.uiContractApprovals;
  return {
    success: true,
    request: { ...request, status },
    ...(closedMonths === undefined ? {} : { closedMonths }),
  };
}

export async function cancelApprovedVacationRequest(): Promise<Transition> {
  const state = window.uiContractApprovals;
  state.decisions += 1;
  state.approved = [];
  return transition('cancelled');
}

answerReads({
  'pending-vacation-for-approver': () => readApprovalContract('pending-vacation-for-approver'),
  'decidable-approved-vacation': () => readApprovalContract('decidable-approved-vacation'),
});
