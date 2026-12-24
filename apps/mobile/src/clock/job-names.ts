import type { FieldSyncToday, FieldSyncTodayAssignment } from '@werkflow/contracts/today';
import type { ClockJobInfo, LiveClockState } from '@werkflow/domain/clock-state';

/** The job of a visit as the clock names one. */
export const jobInfoOf = ({
  jobId,
  title,
  jobNumber,
  customerName,
  project,
}: FieldSyncTodayAssignment): ClockJobInfo => ({
  id: jobId,
  title,
  jobNumber,
  status: '',
  projectName: project?.name ?? null,
  clientName: customerName,
});

/**
 * The clock with its jobs named from the person's day. The server's clock names a job by its title
 * alone, and the one this phone keeps by nothing at all.
 */
export function withJobNames(clock: LiveClockState, day: FieldSyncToday | null): LiveClockState {
  const named = (jobId: string | null | undefined, known: ClockJobInfo | null): ClockJobInfo | null => {
    const visit = jobId && day?.assignments.find((assignment) => assignment.jobId === jobId);
    return visit ? jobInfoOf(visit) : known;
  };
  return {
    ...clock,
    activeJobInfo: named(clock.activeJobId, clock.activeJobInfo),
    resumeJobInfo: named(clock.resumeActivity?.jobId, clock.resumeJobInfo),
  };
}
