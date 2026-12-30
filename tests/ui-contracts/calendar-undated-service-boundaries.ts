import type { UndatedJobs } from '@/lib/calendar/calendar-undated-read';
import { readParkedJobsContract, readParkingContextsContract } from './calendar-service-boundaries';

export const role = location.search.includes('employee')
  ? 'employee'
  : location.search.includes('admin')
    ? 'admin'
    : 'buero';
export function useOrganization() {
  return { activeOrg: { role }, activeOrgId: 'org-a' };
}
declare global {
  interface Window {
    /** The queue the server would read now: a count of jobs, or null for a failed read. */
    undatedOnServer: number | null;
    refuseParkedHalf?: boolean;
  }
}
export function undatedJobs(total: number | null): UndatedJobs | null {
  if (total === null) return null;
  return {
    total,
    jobs: Array.from({ length: total }, (_, index) => ({
      id: String(index),
      title: `Wärmepumpe installieren und Leitungen prüfen ${index + 1}`,
      customer: 'Testbau',
      location: 'Kassel',
    })),
  };
}
async function readQueues(input: { organizationId?: string }) {
  const parked = await readParkedJobsContract();
  const undated = input.organizationId ? undatedJobs(window.undatedOnServer) : undefined;
  return window.refuseParkedHalf
    ? { success: false, error: 'fetch_failed', undated }
    : { ...parked, undated };
}
export async function readInBackground(kind: string, input: { organizationId?: string }) {
  if (kind === 'closed-time-periods') return { success: true, periods: [] };
  if (kind === 'time-approval-holder') return { success: true, holder: null };
  if (kind === 'parked-jobs') return readQueues(input);
  if (kind === 'job-parking-contexts') return readParkingContextsContract();
  throw new Error('Unexpected read: ' + kind);
}
