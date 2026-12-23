// The services of „Zeit nachtragen“: an employee's organization and profile, the read of the chosen
// day, which the spec scripts, and the save, which waits at the write gate.
import type {
  AddManualEntryParams,
  AddManualEntryResult,
  GetTimeEntriesParams,
  GetTimeEntriesResult,
} from '@/lib/time-tracking/types';
import { CLOCK_ORGANIZATION_ID, CLOCK_USER_ID } from './clock-state-fixture';
import { holdWrite } from './held-write-boundary';

export { useOrganization, useUserProfile } from './clock-service-boundaries';

type ManualEntryDayState = {
  /** Every read of the chosen day, in order. */
  reads: GetTimeEntriesParams[];
  /** The next answers, in order: a refusal code, or `lost` for a read that never arrives. Then the day is empty. */
  failures: string[];
};

declare global {
  interface Window {
    uiContractManualEntryDay: ManualEntryDayState;
  }
}

window.uiContractManualEntryDay = { reads: [], failures: [] };

export async function getTimeEntries(params: GetTimeEntriesParams): Promise<GetTimeEntriesResult> {
  window.uiContractManualEntryDay.reads.push(params);
  const failure = window.uiContractManualEntryDay.failures.shift();
  if (failure === 'lost') throw new TypeError('Failed to fetch');
  return failure ? { success: false, error: failure } : { success: true, entries: [] };
}

export async function addManualEntry(params: AddManualEntryParams): Promise<AddManualEntryResult> {
  const refusal = await holdWrite('manual-entry', params);
  if (refusal) return { success: false, error: refusal };
  return {
    success: true,
    entries: params.entries.map((entry, index) => ({
      id: `contract-entry-${index}`,
      userId: CLOCK_USER_ID,
      organizationId: CLOCK_ORGANIZATION_ID,
      entryType: entry.entryType,
      timestamp: entry.timestamp,
      isManual: true,
      jobId: null,
      status: 'pending',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: entry.timestamp,
      updatedAt: entry.timestamp,
    })),
  };
}
