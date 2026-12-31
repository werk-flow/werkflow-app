import type { LiveClockState } from '@/lib/time-tracking/types';

export const CLOCK_ORGANIZATION_ID = '10000000-0000-4000-8000-000000000001';
/** The signed-in person of the clock contracts, also the session of the stubbed Supabase client. */
export const CLOCK_USER_ID = '10000000-0000-4000-8000-0000000000aa';
/** The job whose page opens the activity dialog. */
export const OPENED_JOB_ID = '40000000-0000-4000-8000-0000000000b0';
export const RUNNING_CLOCK_STATE: LiveClockState = {
  organizationId: CLOCK_ORGANIZATION_ID,
  breakPolicy: {
    breakMode: 'manual',
    autoBreakThresholdMinutes: 360,
    autoBreakDurationMinutes: 30,
    secondStep: null,
  },
  dayBreakPolicy: null,
  status: 'working',
  isClockedIn: true,
  isOnBreak: false,
  clockInTime: '2026-09-12T08:00:00.000Z',
  statusStartedAt: '2026-09-12T08:00:00.000Z',
  breakStartTime: null,
  todayMinutes: 30,
  workMinutes: 30,
  breakMinutes: 0,
  trackedBreakMinutes: 0,
  timelineSegments: [],
  activeJobId: null,
  activeJobInfo: null,
  captureModel: 'canonical',
  sessionId: '20000000-0000-4000-8000-000000000001',
  sessionVersion: 7,
  currentSegmentId: '30000000-0000-4000-8000-000000000001',
  currentActivity: { kind: 'work', allocationKind: 'unallocated', jobId: null },
  resumeActivity: { kind: 'work', allocationKind: 'unallocated', jobId: null },
  resumeJobInfo: null,
  recoveryReason: null,
  legacyOpen: false,
  standbyMinutes: 0,
  uncountedStandbyMinutes: 0,
  standbyCountsAsWorkingTime: true,
  travelMinutes: 0,
  calloutMinutes: 0,
  internalMinutes: 0,
  fetchedAt: '2026-09-12T08:30:00.000Z',
};
