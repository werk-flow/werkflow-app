import { readParkedJobsContract, readParkingContextsContract } from './calendar-service-boundaries';

export const role = location.search.includes('employee')
  ? 'employee'
  : location.search.includes('admin')
    ? 'admin'
    : 'buero';
export function useOrganization() {
  return { activeOrg: { role }, activeOrgId: 'org-a' };
}
export async function readInBackground(kind: string) {
  if (kind === 'closed-time-periods') return { success: true, periods: [] };
  if (kind === 'time-approval-holder') return { success: true, holder: null };
  if (kind === 'parked-jobs') return readParkedJobsContract();
  if (kind === 'job-parking-contexts') return readParkingContextsContract();
  throw new Error('Unexpected read: ' + kind);
}
