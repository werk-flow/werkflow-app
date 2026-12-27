import 'server-only';

import { createHash } from 'node:crypto';
import type { OwnClock } from '@werkflow/contracts/own-clock';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import type { ClockJobInfo } from '@werkflow/domain/clock-state';
import type { ActionResult } from '@/lib/action-result';
import type { ActionContext } from '@/lib/org/action-context';
import { readCurrentClockState } from './current-clock-state';

// The caller's own clock for the phone (GET /api/field-sync/v1/clock), from the
// read the web's clock answers with. Admin and Büro read only their own clock
// here too.

/** The job's id and title: the clock's customer, project and state stay on the server. */
function toClockJob(job: ClockJobInfo | null): OwnClock['currentJob'] {
  return job && { id: job.id, title: job.title };
}

/** The caller's own clock now in the context's organization; a source that cannot be read fails it. */
export async function readOwnClock(
  context: ActionContext,
): Promise<ActionResult<{ clock: OwnClock }, 'read_failed'>> {
  const { orgId: organizationId, userId } = context;
  const read = await readCurrentClockState(context);
  if (!read.success) return { success: false, error: 'read_failed' };
  const { state } = read;
  const content = {
    berlinDate: formatBerlinLocalDate(new Date(state.fetchedAt)),
    userId,
    organizationId,
    status: state.status,
    captureModel: state.captureModel,
    sessionId: state.sessionId,
    sessionVersion: state.sessionVersion,
    currentSegmentId: state.currentSegmentId,
    ...('recoveryMeasuredFrom' in state ? { recoveryMeasuredFrom: state.recoveryMeasuredFrom } : {}),
    recoveryReason: state.recoveryReason,
    clockInTime: state.clockInTime,
    statusStartedAt: state.statusStartedAt,
    currentActivity: state.currentActivity,
    currentJob: toClockJob(state.activeJobInfo),
    resumeActivity: state.resumeActivity,
    resumeJob: toClockJob(state.resumeJobInfo),
    todayMinutes: state.todayMinutes,
    workMinutes: state.workMinutes,
    breakMinutes: state.breakMinutes,
    trackedBreakMinutes: state.trackedBreakMinutes,
    standbyMinutes: state.standbyMinutes,
    uncountedStandbyMinutes: state.uncountedStandbyMinutes,
    standbyCountsAsWorkingTime: state.standbyCountsAsWorkingTime,
    breakPolicy: state.breakPolicy,
    dayBreakPolicy: state.dayBreakPolicy,
  };
  // The read's instant is outside the version, so an unchanged clock can answer 304.
  const version = createHash('sha256').update(JSON.stringify(content)).digest('base64url');
  return { success: true, clock: { version, confirmedAt: state.fetchedAt, ...content } };
}
