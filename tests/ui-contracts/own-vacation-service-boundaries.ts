// Isolated stand-in for the own vacation overview, the count of vacation days and the person's two writes.
// A count and a write stay open until the spec lets them answer.
import type { VacationRequestListItem } from '@/lib/vacation/actions';
import { holdWrite } from './held-write-boundary';
import { answerReads } from './background-read-boundaries';

type VacationActions = typeof import('@/lib/vacation/actions');

declare global {
  interface Window {
    vacationRead?: PromiseWithResolvers<void>;
    uiContractOwnVacation: {
      /** Null: the person has no personnel record. */
      employeeRecordId: string | null;
      requests: VacationRequestListItem[];
      entitlementDays?: number;
      fractionalDays?: boolean;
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

function readOwnVacationContract(): Awaited<ReturnType<VacationActions['getOwnVacationOverview']>> {
  const { employeeRecordId, requests, entitlementDays = null, fractionalDays } = window.uiContractOwnVacation;
  const takenDays = fractionalDays ? 20.5 : 10;
  return {
    success: true,
    overview: {
      employeeRecordId,
      businessDate: '2026-10-29',
      year: 2026,
      // Without an entitlement the request carries its hint, the longest form there is.
      balance: {
        year: 2026,
        entitlementDays,
        takenDays,
        pendingDays: fractionalDays ? 12.5 : requests.length ? 5 : 0,
        remainingDays: entitlementDays === null ? null : entitlementDays - takenDays,
      },
      plannedDays: fractionalDays ? 10.5 : entitlementDays && requests.length ? 2 : 0,
      requests: structuredClone(requests).sort(
        (a, b) => b.startDate.localeCompare(a.startDate) || a.id.localeCompare(b.id),
      ),
    },
  };
}

async function readVacationDaysContract(): Promise<{ success: true; totalDays: number }> {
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
  const vacation = window.uiContractOwnVacation;
  vacation.requests = vacation.requests.map((item) =>
    item.id === input.requestId ? { ...item, status: 'withdrawn' } : item,
  );
  const withdrawn = vacation.requests.find((item) => item.id === input.requestId);
  if (!withdrawn) throw new Error('Expected the withdrawn request in the fixture');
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
  'own-vacation-overview': async () => {
    await window.vacationRead?.promise;
    return readOwnVacationContract();
  },
  'vacation-days-preview': () => readVacationDaysContract(),
});
