import type { LiveClockState } from '../clock-state';
import type { OutboxHolder } from '../time-outbox-record';

// A person and their clock, as the clock and outbox tests share them.

export const WORKER: OutboxHolder = {
  userId: '10000000-0000-4000-8000-00000000000a',
  organizationId: '20000000-0000-4000-8000-00000000000a',
};

const JOB_ID = '30000000-0000-4000-8000-000000000001';

export const SESSION_ID = '40000000-0000-4000-8000-000000000001';

export const CLOCKED_OUT: LiveClockState = {
  organizationId: WORKER.organizationId,
  breakPolicy: {
    breakMode: 'manual',
    autoBreakThresholdMinutes: 360,
    autoBreakDurationMinutes: 30,
    secondStep: null,
  },
  dayBreakPolicy: null,
  status: 'clocked_out',
  isClockedIn: false,
  isOnBreak: false,
  clockInTime: null,
  recoveryMeasuredFrom: null,
  statusStartedAt: null,
  breakStartTime: null,
  todayMinutes: 0,
  workMinutes: 0,
  breakMinutes: 0,
  trackedBreakMinutes: 0,
  timelineSegments: [],
  activeJobId: null,
  activeJobInfo: null,
  captureModel: 'none',
  sessionId: null,
  sessionVersion: null,
  currentSegmentId: null,
  currentActivity: null,
  resumeActivity: null,
  resumeJobInfo: null,
  recoveryReason: null,
  legacyOpen: false,
  standbyMinutes: 0,
  uncountedStandbyMinutes: 0,
  standbyCountsAsWorkingTime: true,
  travelMinutes: 0,
  calloutMinutes: 0,
  internalMinutes: 0,
  fetchedAt: '2026-11-11T06:00:00.000Z',
};

export const WORKING: LiveClockState = {
  ...CLOCKED_OUT,
  status: 'working',
  isClockedIn: true,
  clockInTime: '2026-11-11T06:00:00.000Z',
  recoveryMeasuredFrom: '2026-11-11T06:00:00.000Z',
  statusStartedAt: '2026-11-11T06:00:00.000Z',
  activeJobId: JOB_ID,
  activeJobInfo: {
    id: JOB_ID,
    title: 'Heizung tauschen',
    jobNumber: 'AUF-1',
    status: 'in_arbeit',
    projectName: 'Neubau Musterweg',
    clientName: 'Erika Beispiel',
  },
  captureModel: 'canonical',
  sessionId: SESSION_ID,
  sessionVersion: 3,
  currentActivity: { kind: 'work', allocationKind: 'job', jobId: JOB_ID },
  resumeActivity: { kind: 'work', allocationKind: 'job', jobId: JOB_ID },
};
