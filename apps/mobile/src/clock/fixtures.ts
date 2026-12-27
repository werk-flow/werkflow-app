import { ANNA, ORGANIZATION } from '../session/fixtures';

const JOB = { id: '30000000-0000-4000-8000-000000000001', title: 'Heizkörper austauschen' };

/** An answer of `GET /api/field-sync/v1/clock` with every field of its contract: Anna on a break from a job. */
export const ownClockAnswer = {
  version: 'QmVpc3BpZWw',
  confirmedAt: '2026-12-23T11:00:00.000Z',
  berlinDate: '2026-12-23',
  userId: ANNA,
  organizationId: ORGANIZATION,
  status: 'on_break',
  captureModel: 'canonical',
  sessionId: '40000000-0000-4000-8000-000000000001',
  sessionVersion: 4,
  currentSegmentId: '60000000-0000-4000-8000-000000000002',
  recoveryReason: null,
  clockInTime: '2026-12-23T06:00:00.000Z',
  recoveryMeasuredFrom: '2026-12-23T06:00:00.000Z',
  statusStartedAt: '2026-12-23T10:45:00.000Z',
  currentActivity: { kind: 'break', allocationKind: 'none' },
  currentJob: null,
  resumeActivity: { kind: 'work', allocationKind: 'job', jobId: JOB.id },
  resumeJob: JOB,
  todayMinutes: 285,
  workMinutes: 285,
  breakMinutes: 0,
  trackedBreakMinutes: 0,
  standbyMinutes: 0,
  uncountedStandbyMinutes: 0,
  standbyCountsAsWorkingTime: true,
  breakPolicy: {
    breakMode: 'manual',
    autoBreakThresholdMinutes: 360,
    autoBreakDurationMinutes: 30,
    secondStep: null,
  },
  dayBreakPolicy: null,
};
