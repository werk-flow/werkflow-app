import type { OwnTime } from '@werkflow/contracts/own-time';
import { ANNA, ORGANIZATION } from '../session/fixtures';
import type { OwnEntry } from './own-time';

type Entry = OwnTime['entries'][number];

const WORK_JOB = 'c0000000-0000-4000-8000-000000000001';
export const EMPLOYEE_RECORD = 'e1000000-0000-4000-8000-000000000001';
export const entryOf = (
  id: string,
  entryType: string,
  timestamp: string,
  more: Partial<Entry> = {},
): Entry => ({
  id,
  entryType,
  activityKind: entryType.startsWith('break') ? null : 'work',
  timestamp,
  jobId: null,
  status: 'approved',
  isManual: false,
  pendingCorrection: null,
  inClosedPeriod: false,
  correctionSource: { kind: 'canonical_segment', id: `segment-${id}`, version: '1' },
  ...more,
});

/** An entry as the app reads it, for a test that needs no read. */
export const ownEntryOf = (entryType: OwnEntry['entryType'], timestamp: string): OwnEntry => ({
  id: 'a',
  userId: ANNA,
  entryType,
  activityKind: 'work',
  timestamp,
  jobId: WORK_JOB,
  status: 'approved',
  isManual: false,
  pendingCorrection: null,
  inClosedPeriod: false,
  correctionSource: { kind: 'canonical_segment', id: 'b1000000-0000-4000-8000-000000000001', version: '1' },
  owner: {
    binding: { userId: ANNA, organizationId: ORGANIZATION, generation: 1, signIn: 1 },
    employeeRecordId: EMPLOYEE_RECORD,
  },
  movable: true,
});

/** What the server answers for Anna: two days, the later one still running at `confirmedAt`. */
export const ownTimeAnswer = (more: Partial<OwnTime> = {}): OwnTime => ({
  version: '1',
  confirmedAt: '2026-12-23T11:00:00.000Z',
  userId: ANNA,
  organizationId: ORGANIZATION,
  employeeRecordId: EMPLOYEE_RECORD,
  from: '2026-11-23',
  to: '2027-01-06',
  entries: [
    entryOf('a', 'clock_in', '2026-12-22T06:00:00.000Z', { jobId: WORK_JOB }),
    entryOf('b', 'clock_out', '2026-12-22T10:30:00.000Z', { jobId: WORK_JOB }),
    entryOf('c', 'clock_in', '2026-12-23T06:00:00.000Z'),
  ],
  jobs: [{ id: WORK_JOB, jobNumber: 'AUF-2026-1', title: 'Heizung warten' }],
  timeAccount: {
    account: { currentBalanceMinutes: 90, openedOn: '2026-09-01' },
    periods: [
      {
        id: 'november',
        startDate: '2026-11-01',
        endDate: '2026-11-30',
        state: 'closed',
        outcome: {
          computed: true,
          targetMinutes: 9600,
          creditedMinutes: 9690,
          periodDeltaMinutes: 90,
          closingBalanceMinutes: 90,
        },
      },
      {
        id: 'october',
        startDate: '2026-10-01',
        endDate: '2026-10-31',
        state: 'prepared',
        outcome: { computed: false, causes: ['missing_policy'] },
      },
    ],
    hasMorePeriods: false,
    events: [],
    hasMoreEvents: false,
  },
  ...more,
});
