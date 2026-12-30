// Isolated stand-in for the own vacation overview, the count of vacation days and the person's two writes.
// A count and a write stay open until the spec lets them answer.
import type { VacationRequestListItem } from '@/lib/vacation/actions';
import { holdWrite } from './held-write-boundary';
import { answerReads } from './background-read-boundaries';

type VacationActions = typeof import('@/lib/vacation/actions');

declare global {
  interface Window {
    uiContractOwnVacation: {
      /** Null: the person has no personnel record. */
      employeeRecordId: string | null;
      requests: VacationRequestListItem[];
      /** Lets the open count of vacation days answer. */
      count: (() => void) | null;
    };
  }
}

const request: VacationRequestListItem = {
  id: 'contract-own-vacation',
  organizationId: 'contract-organization',
  employeeRecordId: 'contract-employee',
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
  totalDays: 5,
};

window.uiContractOwnVacation = {
  employeeRecordId: 'contract-employee',
  requests: [request],
  count: null,
};

export function useOrganization(): { activeOrgId: string } {
  return { activeOrgId: 'contract-organization' };
}

export function readOwnVacationContract(): Awaited<ReturnType<VacationActions['getOwnVacationOverview']>> {
  const { employeeRecordId, requests } = window.uiContractOwnVacation;
  return {
    success: true,
    overview: {
      employeeRecordId,
      businessDate: '2026-10-29',
      year: 2026,
      // Without an entitlement the request carries its hint, the longest form there is.
      balance: { year: 2026, entitlementDays: null, takenDays: 10, pendingDays: 5, remainingDays: null },
      plannedDays: 0,
      requests: structuredClone(requests),
    },
  };
}

export async function readVacationDaysContract(): Promise<{ success: true; totalDays: number }> {
  await new Promise<void>((resolve) => {
    window.uiContractOwnVacation.count = resolve;
  });
  return { success: true, totalDays: 1 };
}

export async function withdrawVacationRequest(
  input: Parameters<VacationActions['withdrawVacationRequest']>[0],
): ReturnType<VacationActions['withdrawVacationRequest']> {
  const refusal = await holdWrite('withdraw-vacation-request', input);
  if (refusal) return { success: false, error: refusal };
  const withdrawn = { ...request, status: 'withdrawn' as const };
  window.uiContractOwnVacation.requests = [withdrawn];
  return { success: true, request: withdrawn };
}

export async function createVacationRequest(
  input: Parameters<VacationActions['createVacationRequest']>[0],
): ReturnType<VacationActions['createVacationRequest']> {
  const refusal = await holdWrite('create-vacation-request', input);
  if (refusal) return { success: false, error: refusal };
  const state = window.uiContractOwnVacation;
  const { startDate, endDate } = input;
  const created = { ...request, id: 'contract-new-vacation', startDate, endDate, totalDays: 1 };
  state.requests = [created, ...state.requests];
  return { success: true, request: created };
}

answerReads({
  'own-vacation-overview': () => readOwnVacationContract(),
  'vacation-days-preview': () => readVacationDaysContract(),
});
