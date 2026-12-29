// Isolated stand-in for `@/lib/time-accounts/actions` and `decision-actions`: the opening date
// correction reads its accounts as route props, and a correction waits in the
// write gate until the spec answers it. An accepted correction moves the date
// and adds its history line, then re-renders the route as revalidatePath does.
// An opening of missing accounts waits in the same gate; an accepted one takes
// its people off the list of missing accounts. An adjustment request waits in
// the gate with its fields as the form sent them.
import type { TimeAccountActionResult } from '@/lib/time-accounts/messages';
import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import { holdWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

declare global {
  interface Window {
    uiContractTimeAccounts: TimeAccountSettingsData['accounts'];
    uiContractMissingAccounts: TimeAccountSettingsData['missingAccounts'];
    uiContractPendingAdjustments: TimeAccountSettingsData['pendingAdjustments'];
    /** The suggested start date the settings read returns; a spec moves it to model a month closed elsewhere. */
    uiContractSuggestedStart: string;
  }
}

window.uiContractPendingAdjustments = [
  {
    id: 'contract-request-decidable',
    employeeName: 'Kevin Kontrakt',
    kind: 'payout',
    minutes: -150,
    effectiveDate: '2026-11-02',
    reason: 'Auszahlung mit dem Novemberlohn',
    version: 3,
    canApprove: true,
    ownProposal: false,
  },
  {
    id: 'contract-request-own',
    employeeName: 'Anna Anfang',
    kind: 'expiry',
    minutes: -60,
    effectiveDate: '2026-11-02',
    reason: 'Verfall zum Quartalsende',
    version: 5,
    canApprove: false,
    ownProposal: true,
  },
];

window.uiContractMissingAccounts = [
  {
    employeeRecordId: 'contract-missing-anna',
    employeeName: 'Anna Anfang',
    entryDate: '2026-03-01',
    exitDate: null,
  },
  {
    employeeRecordId: 'contract-missing-bernd',
    employeeName: 'Bernd Beginn',
    entryDate: null,
    exitDate: '2026-12-31',
  },
];

window.uiContractSuggestedStart = '2026-09-01';

window.uiContractTimeAccounts = [
  {
    id: 'contract-account',
    employeeRecordId: 'contract-worker-record',
    employeeName: 'Kevin Kontrakt',
    currentBalanceMinutes: 0,
    version: 1,
    openedOn: '2026-10-29',
    canCorrectOpenedOn: true,
    openingCorrections: [],
  },
];

export async function correctTimeAccountOpeningDate(
  formData: FormData,
): Promise<TimeAccountActionResult<'correctOpening'>> {
  const input = Object.fromEntries(formData);
  const refusal = await holdWrite('correct-opening-date', input);
  if (refusal === 'opening_date_locked') return { success: false, error: refusal };
  if (refusal !== null) return { success: false, error: 'correction_failed' };
  window.uiContractTimeAccounts = window.uiContractTimeAccounts.map((account) =>
    account.id === input.accountId
      ? {
          ...account,
          openedOn: String(input.openedOn),
          version: account.version + 1,
          openingCorrections: [
            ...account.openingCorrections,
            {
              id: 'contract-correction',
              previousOpenedOn: account.openedOn,
              correctedOpenedOn: String(input.openedOn),
              reason: String(input.reason),
              createdAt: '2026-10-30T10:00:00.000Z',
            },
          ],
        }
      : account,
  );
  window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  return { success: true };
}

export async function openTimeAccounts(input: {
  openedOn: string;
  reason: string;
  openings: ReadonlyArray<{ employeeRecordId: string; openingBalance: string }>;
}): Promise<TimeAccountActionResult<'openAccount'>> {
  const refusal = await holdWrite('open-time-accounts', input);
  if (refusal === 'opening_date_locked') return { success: false, error: refusal };
  if (refusal !== null) return { success: false, error: 'open_failed' };
  const opened = new Set(input.openings.map((opening) => opening.employeeRecordId));
  window.uiContractMissingAccounts = window.uiContractMissingAccounts.filter(
    (employee) => !opened.has(employee.employeeRecordId),
  );
  window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
  return { success: true };
}

export async function submitTimeAccountAdjustment(
  formData: FormData,
): Promise<TimeAccountActionResult<'submitAdjustment'>> {
  const refusal = await holdWrite('submit-adjustment', Object.fromEntries(formData));
  if (refusal === 'invalid_hours' || refusal === 'stale_version') return { success: false, error: refusal };
  return refusal === null ? { success: true } : { success: false, error: 'adjustment_failed' };
}

function removePendingAdjustment(requestId: FormDataEntryValue | null): void {
  window.uiContractPendingAdjustments = window.uiContractPendingAdjustments.filter(
    (request) => request.id !== requestId,
  );
  window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
}

export async function decideTimeAccountAdjustment(
  formData: FormData,
): Promise<TimeAccountActionResult<'decideAdjustment'>> {
  const refusal = await holdWrite('decide-adjustment', Object.fromEntries(formData));
  if (refusal === 'request_not_pending') return { success: false, error: refusal };
  if (refusal !== null) return { success: false, error: 'decision_failed' };
  removePendingAdjustment(formData.get('requestId'));
  return { success: true };
}

export async function withdrawTimeAccountAdjustment(
  formData: FormData,
): Promise<TimeAccountActionResult<'withdrawAdjustment'>> {
  const refusal = await holdWrite('withdraw-adjustment', Object.fromEntries(formData));
  if (refusal !== null) return { success: false, error: 'withdraw_failed' };
  removePendingAdjustment(formData.get('requestId'));
  return { success: true };
}

export async function assignEmployeeTimePolicy(
  formData: FormData,
): Promise<TimeAccountActionResult<'assignPolicy'>> {
  const refusal = await holdWrite('assign-policy', Object.fromEntries(formData));
  return refusal === null ? { success: true } : { success: false, error: 'assignment_failed' };
}

export async function savePayrollMapping(
  input: unknown,
): Promise<TimeAccountActionResult<'createMapping', { version: number }>> {
  const refusal = await holdWrite('mapping', input);
  return refusal === null ? { success: true, version: 1 } : { success: false, error: 'stale_version' };
}
export async function createStarterTimePolicy(
  data: FormData,
): Promise<TimeAccountActionResult<'createPolicy'>> {
  const refusal = await holdWrite('create-policy', Object.fromEntries(data));
  return refusal === null ? { success: true } : { success: false, error: 'policy_save_failed' };
}

export function useRouter() {
  return {
    refresh: () => window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT)),
    push: (path: string) => window.history.pushState(null, '', path),
  };
}
export async function prepareTimePeriod(
  data: FormData,
): Promise<TimeAccountActionResult<'prepare', { periodId: string }>> {
  const refusal = await holdWrite('prepare-period', Object.fromEntries(data));
  return refusal === null
    ? { success: true, periodId: 'prepared' }
    : { success: false, error: 'prepare_failed' };
}

export async function decidePeriodFinding(data: FormData) {
  const refusal = await holdWrite('decide-finding', Object.fromEntries(data));
  return refusal ? { success: false, error: 'decision_failed' } : { success: true };
}
export async function reopenTimePeriod(data: FormData) {
  const refusal = await holdWrite('reopen-period', Object.fromEntries(data));
  return refusal ? { success: false, error: 'reopen_failed' } : { success: true };
}
export async function closeTimePeriod(data: FormData) {
  const refusal = await holdWrite('close-period', Object.fromEntries(data));
  return refusal
    ? { success: false, error: 'period_open_sessions', employeeNames: ['Anna Beispiel'] }
    : { success: true };
}
export async function generatePayrollExport(data: FormData) {
  const refusal = await holdWrite('generate', Object.fromEntries(data));
  return refusal ? { success: false, error: 'export_failed' } : { success: true };
}
export async function downloadPayrollExport(data: FormData) {
  await holdWrite('download', Object.fromEntries(data));
  return { success: false, error: 'download_failed' };
}
