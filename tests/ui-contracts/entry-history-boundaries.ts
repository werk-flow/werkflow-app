import type { TimeEntry } from '@/lib/time-tracking/types';
import { correctionFactToEntry, type TimeCorrectionFact } from '@/lib/time-corrections/types';
export { unexpectedWrite as withdrawPendingSubmission } from './held-write-boundary';

type RefreshChange = 'pending' | 'removed' | 'earlier';

declare global {
  interface Window {
    finishHistoryRefresh: (change: RefreshChange) => void;
  }
}
let reads = 0;
function historyRole() {
  if (window.uiContractFixture === 'entry-history-admin') return 'admin';
  return window.uiContractFixture === 'entry-history-employee' ? 'employee' : 'buero';
}
// Admin and employee read their own time, Büro reads someone else's.
function ownHistory() {
  return historyRole() !== 'buero';
}

export function useOrganization() {
  return { activeOrg: { role: historyRole() } };
}

export function useUserProfile() {
  return { profile: { id: ownHistory() ? 'worker' : 'office' } };
}

// One applied correction. The drive from 09:00 to 09:45 Berlin sits between breaks.
function applied(
  factId: string,
  entryType: TimeCorrectionFact['entryType'],
  time: string,
  activityKind: TimeCorrectionFact['activityKind'],
) {
  return correctionFactToEntry(
    {
      factId,
      employeeRecordId: 'r1',
      userId: 'worker',
      entryType,
      timestamp: '2026-09-07T' + time + ':00.000Z',
      jobId: null,
      activityKind,
      isManual: false,
    },
    {
      applicationId: 'day',
      appliedAt: '2026-09-08T10:00:00Z',
      appliedBy: 'office',
      sourceFingerprint: 'version',
    },
  );
}

// projectedTransitionEntries numbers all employees' points together.
function clockIn(userId: string, time: string, index: number): TimeEntry {
  return {
    ...applied('clock', 'clock_in', time, 'work'),
    userId,
    id: userId + ':0:' + index + ':clock_in',
    correctionApplicationId: undefined,
    correctionSourceFingerprint: undefined,
    canonicalSegmentId: userId,
    sourceKind: 'canonical_segment',
    sourceVersion: 'v1',
  };
}

export async function readInBackground(kind: string, input: { status?: string }) {
  switch (kind) {
    case 'time-entries': {
      const finalBreak = window.uiContractFixture === 'entry-history-final-break';
      const lastKind = finalBreak ? 'break' : 'work';
      const entries = [
        applied('start', 'clock_in', '05:00', 'work'),
        applied('pause', 'break_start', '06:45', 'break'),
        applied('drive', 'break_end', '07:00', 'travel'),
        applied('pause-again', 'break_start', '07:45', 'break'),
        applied('resume', 'break_end', '08:00', lastKind),
        applied('end', 'clock_out', finalBreak ? '08:00' : '10:00', lastKind),
      ];
      if (window.uiContractFixture === 'entry-history-refresh') {
        const change =
          ++reads === 1
            ? null
            : await new Promise<RefreshChange>((resolve) => {
                window.finishHistoryRefresh = resolve;
              });
        if (change === 'removed') return { success: true, entries: [] };
        if (change !== 'pending') {
          if (change === 'earlier') entries.push(clockIn('other', '10:30', 0));
          entries.push(clockIn('worker', '11:00', change ? 1 : 0));
          return { success: true, entries };
        }
      } else if (window.uiContractFixture !== 'entry-history-pending' || input.status)
        return { success: true, entries };
      // Only an unfiltered window reads pending correction sources.
      return {
        success: true,
        entries: [
          ...entries.map((entry) => ({ ...entry, pendingCorrectionRequestId: 'pending' })),
          { ...clockIn('worker', '11:00', 0), status: 'pending' },
        ],
      };
    }
    case 'profiles-by-ids':
      return { success: true, profiles: { worker: { firstName: 'Alex', lastName: 'Test' } } };
    case 'time-correction-form-options': {
      const role = historyRole();
      return {
        success: true,
        options: {
          currentEmployeeRecordId: ownHistory() ? 'r1' : 'r2',
          people: [
            {
              employeeRecordId: 'r1',
              userId: 'worker',
              name: 'Alex Test',
              role: ownHistory() ? role : 'employee',
            },
            { employeeRecordId: 'r2', userId: 'office', name: 'Büro Test', role },
          ],
        },
      };
    }
    default:
      throw new Error('Unexpected history read: ' + kind);
  }
}
