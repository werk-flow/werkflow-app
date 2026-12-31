import type { UndatedJobs } from '@/lib/calendar/calendar-undated-read';
import {
  contractJob,
  readParkedJobsContract,
  readParkingContextsContract,
} from './calendar-service-boundaries';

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
    /** The job that just got a date: the queue closes up behind it. */
    plannedJob?: number | undefined;
    /** The text of everything that moved since the spec began to watch. */
    movedText?: string[];
    refuseParkedHalf?: boolean;
  }
}
function undatedJobs(total: number | null): UndatedJobs | null {
  if (total === null) return null;
  return {
    total,
    // The server names six jobs at most.
    jobs: Array.from({ length: Math.min(total, 6) + 1 }, (_, index) => ({
      id: String(index),
      title: `Wärmepumpe installieren und Leitungen prüfen ${index + 1}`,
      customer: 'Testbau',
      location: 'Kassel',
    }))
      .filter((_, index) => index !== window.plannedJob)
      .slice(0, Math.min(total, 6)),
  };
}
async function readQueues(input: { organizationId?: string }) {
  const undated = input.organizationId ? undatedJobs(window.undatedOnServer) : undefined;
  const parked = await readParkedJobsContract();
  return window.refuseParkedHalf
    ? { success: false, error: 'fetch_failed', undated }
    : { ...parked, undated };
}
export async function readInBackground(kind: string, input: { organizationId?: string; jobId?: string }) {
  if (kind === 'closed-time-periods') return { success: true, periods: [] };
  if (kind === 'time-approval-holder') return { success: true, holder: null };
  if (kind === 'parked-jobs') return readQueues(input);
  // Another user planned the queue's first job; the queue may still show it.
  if (kind === 'job-details' && input.jobId === '0')
    return { success: true, job: { ...contractJob('Wärmepumpe installieren'), id: input.jobId } };
  if (kind === 'job-parking-contexts') return readParkingContextsContract();
  throw new Error('Unexpected read: ' + kind);
}
