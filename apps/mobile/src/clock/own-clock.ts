import { timeActivitySelectionSchema } from '@werkflow/contracts/activity-selection-schema';
import { z } from '@werkflow/contracts/zod';
import type { ClockJobInfo, LiveClockState } from '@werkflow/domain/clock-state';
import type { Answer, createFieldSyncClient } from '@/api/field-sync-client';
import type { Binding } from '@/session/session';

// The one place that knows the answer of `GET /api/field-sync/v1/clock`. Once its contract
// (`@werkflow/contracts/own-clock`, werk-flow/werkflow-planning#1204) is on `main`, its schema replaces
// `clockSchema`. As every reader of the app it drops a field it does not know (store/day-schema.ts).

export const FIELD_SYNC_CLOCK_PATH = '/api/field-sync/v1/clock';
const job = z.object({ id: z.string(), title: z.string() }).nullable();
const breakPolicy = z.object({
  breakMode: z.enum(['manual', 'automatic']),
  autoBreakThresholdMinutes: z.number(),
  autoBreakDurationMinutes: z.number(),
  secondStep: z.object({ thresholdMinutes: z.number(), durationMinutes: z.number() }).nullable(),
});
const clockSchema = z.object({
  confirmedAt: z.string(),
  userId: z.string(),
  organizationId: z.string(),
  status: z.enum(['clocked_out', 'working', 'on_break']),
  captureModel: z.enum(['canonical', 'legacy', 'none']),
  sessionId: z.string().nullable(),
  sessionVersion: z.number().nullable(),
  currentSegmentId: z.string().nullable(),
  recoveryReason: z.string().nullable(),
  clockInTime: z.string().nullable(),
  statusStartedAt: z.string().nullable(),
  currentActivity: timeActivitySelectionSchema.nullable(),
  currentJob: job,
  resumeActivity: timeActivitySelectionSchema.nullable(),
  resumeJob: job,
  todayMinutes: z.number(),
  workMinutes: z.number(),
  breakMinutes: z.number(),
  trackedBreakMinutes: z.number(),
  standbyMinutes: z.number(),
  uncountedStandbyMinutes: z.number(),
  standbyCountsAsWorkingTime: z.boolean(),
  breakPolicy,
  dayBreakPolicy: breakPolicy.nullable(),
});

/** The answer names a job by its id and title alone. */
const jobInfo = (named: z.infer<typeof job>): ClockJobInfo | null =>
  named && { ...named, jobNumber: null, status: '', projectName: null, clientName: null };

/**
 * The clock of the person of `binding` as the shared rules read it. The answer leaves out what follows from
 * the rest, and the minutes per activity and the timeline, which the phone's clock does not show.
 */
export async function readOwnClock(
  request: ReturnType<typeof createFieldSyncClient>['request'],
  binding: Binding,
): Promise<Answer<LiveClockState>> {
  const answer = await request(binding, { path: FIELD_SYNC_CLOCK_PATH }, clockSchema);
  if (answer.kind !== 'ok') return answer;
  const { confirmedAt, userId, currentJob, resumeJob, ...clock } = answer.value;
  // Another person's or organization's clock is a fault of the server.
  if (userId !== binding.userId || clock.organizationId !== binding.organizationId) return { kind: 'failed' };
  const { status, currentActivity } = clock;
  return {
    kind: 'ok',
    value: {
      ...clock,
      isClockedIn: status !== 'clocked_out',
      isOnBreak: status === 'on_break',
      legacyOpen: clock.captureModel === 'legacy',
      breakStartTime: status === 'on_break' ? clock.statusStartedAt : null,
      activeJobId: currentActivity?.allocationKind === 'job' ? currentActivity.jobId : null,
      activeJobInfo: jobInfo(currentJob),
      resumeJobInfo: jobInfo(resumeJob),
      timelineSegments: [],
      travelMinutes: 0,
      calloutMinutes: 0,
      internalMinutes: 0,
      fetchedAt: confirmedAt,
    },
  };
}
