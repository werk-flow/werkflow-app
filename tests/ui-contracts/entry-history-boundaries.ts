import type { TimeEntry } from '@/lib/time-tracking/types';
import { correctionFactToEntry, type TimeCorrectionFact } from '@/lib/time-corrections/types';
export { unexpectedWrite as withdrawPendingSubmission } from './held-write-boundary';

type RefreshChange = 'pending' | 'removed' | 'earlier';

declare global {
  interface Window {
    longHistory?: boolean;
    holdHistory?: boolean;
    /** Keeps the correction form loading until `releaseCorrectionOptions`. */
    holdCorrectionOptions?: boolean;
    releaseCorrectionOptions: () => void;
    failHistory?: boolean;
    historyWindowReads?: { kind: string; from: string; to: string; signal: AbortSignal }[];
    releaseHistory: () => void;
    finishHistoryRefresh: (change: RefreshChange) => void;
  }
}
let reads = 0;
const fixture = window.uiContractFixture;
// Admin and employee read their own time, Büro reads someone else's.
const worker = {
  employeeRecordId: 'r1',
  userId: 'worker',
  name: 'Alex Test',
  role: fixture === 'entry-history-admin' ? 'admin' : 'employee',
};
const office = { employeeRecordId: 'r2', userId: 'office', name: 'Büro Test', role: 'buero' };
const viewer = fixture === 'entry-history-admin' || fixture === 'entry-history-employee' ? worker : office;
export const useOrganization = () => ({ activeOrg: { role: viewer.role } });
export const useUserProfile = () => ({ profile: { id: viewer.userId } });

// One applied correction. The drive from 09:00 to 09:45 Berlin sits between breaks.
function applied(
  factId: string,
  entryType: TimeCorrectionFact['entryType'],
  time: string,
  activityKind: TimeCorrectionFact['activityKind'],
) {
  const timestamp = '2026-09-07T' + time + ':00.000Z';
  const { employeeRecordId, userId } = worker;
  return correctionFactToEntry(
    { factId, employeeRecordId, userId, entryType, timestamp, jobId: null, activityKind, isManual: false },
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

export async function readInBackground(
  kind: string,
  input: { status?: string; from?: string; to?: string },
  signal: AbortSignal,
) {
  const { from, to } = input;
  if (from && to) window.historyWindowReads?.push({ kind, from, to, signal });
  switch (kind) {
    case 'time-entry-audit-events': {
      const before = {
        entryType: 'clock_in',
        timestamp: '2026-09-07T05:30:00Z',
        jobId: null,
        status: 'approved',
      };
      const edit = {
        id: 'edit',
        entryId: 'in',
        action: 'edit',
        userId: 'admin',
        actorId: 'admin',
        actorName: 'Robin Beispiel',
        personName: 'Robin Beispiel',
        createdAt: '2026-09-09T08:30:00Z',
        before,
        after: { ...before, timestamp: '2026-09-07T05:00:00Z' },
      };
      const employeeEdit = {
        ...edit,
        id: 'employee',
        userId: 'worker',
        personName: 'Alex Test',
        createdAt: '2026-09-09T08:45:00Z',
      };
      const deletion = {
        ...employeeEdit,
        id: 'deletion',
        userId: 'former',
        personName: 'Kim Muster',
        action: 'delete',
        after: null,
        createdAt: '2026-09-09T08:35:00Z',
      };
      const decision = {
        ...edit,
        id: 'decision',
        before: { ...before, status: 'pending_delete' },
        after: before,
        createdAt: '2026-09-09T08:25:00Z',
      };
      const repeatedHour = {
        ...edit,
        id: 'repeated-hour',
        before: { ...before, timestamp: '2026-10-25T00:30:00Z' },
        after: { ...before, timestamp: '2026-10-25T01:30:00Z' },
        createdAt: '2026-10-26T08:30:00Z',
      };
      return { success: true, events: [repeatedHour, employeeEdit, deletion, edit, decision] };
    }
    case 'time-entries': {
      if (window.failHistory) return { success: false, error: 'fetch_failed' };
      if (window.holdHistory)
        await new Promise<void>((resolve) => {
          window.releaseHistory = resolve;
        });
      if (input.status === 'rejected') return { success: true, entries: [] };
      if (window.longHistory) {
        const entries = Array.from({ length: 51 }, (_, index) => {
          const time = (minute: number) =>
            '0' + (5 + Math.floor(minute / 60)) + ':' + String(minute % 60).padStart(2, '0');
          return [
            applied('in' + index, 'clock_in', time(index * 2), 'work'),
            applied('out' + index, 'clock_out', time(index * 2 + 1), 'work'),
          ];
        }).flat();
        return { success: true, entries };
      }
      const finalBreak = fixture === 'entry-history-final-break';
      const lastKind = finalBreak ? 'break' : 'work';
      const entries = [
        applied('start', 'clock_in', '05:00', 'work'),
        applied('pause', 'break_start', '06:45', 'break'),
        applied('drive', 'break_end', '07:00', 'travel'),
        applied('pause-again', 'break_start', '07:45', 'break'),
        applied('resume', 'break_end', '08:00', lastKind),
        applied('end', 'clock_out', finalBreak ? '08:00' : '10:00', lastKind),
      ];
      if (fixture === 'entry-history-refresh') {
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
      } else if (fixture !== 'entry-history-pending' || input.status) return { success: true, entries };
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
    case 'time-correction-form-options':
      if (window.holdCorrectionOptions)
        await new Promise<void>((resolve) => {
          window.releaseCorrectionOptions = resolve;
        });
      return {
        success: true,
        options: { currentEmployeeRecordId: viewer.employeeRecordId, people: [worker, office] },
      };
    default:
      throw new Error('Unexpected history read: ' + kind);
  }
}
