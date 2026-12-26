import { ownClockSchema } from '@werkflow/contracts/own-clock';
import { z } from '@werkflow/contracts/zod';
import type { ClockJobInfo, LiveClockState } from '@werkflow/domain/clock-state';
import type { Answer, createFieldSyncClient } from '@/api/field-sync-client';
import type { Binding } from '@/session/session';

// The one place that knows the answer of `GET /api/field-sync/v1/clock`. As every reader of the app it
// drops a field it does not know (store/day-schema.ts).

const PATH = '/api/field-sync/v1/clock';
const { shape } = ownClockSchema;
const job = z.object(shape.currentJob.unwrap().shape).nullable();
const breakPolicy = z.object({
  ...shape.breakPolicy.shape,
  secondStep: z.object(shape.breakPolicy.shape.secondStep.unwrap().shape).nullable(),
});
const clockSchema = z
  .object({ ...shape, currentJob: job, resumeJob: job, breakPolicy, dayBreakPolicy: breakPolicy.nullable() })
  .omit({ version: true, berlinDate: true });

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
  const answer = await request(binding, { path: PATH }, clockSchema);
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
