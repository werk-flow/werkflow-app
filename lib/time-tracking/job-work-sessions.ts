import type { TimeEntry, WorkSession } from './types';
import { calculateWorkSessions } from './work-sessions';

/** A work session of this job; sessions without a clock-in are filtered out. */
export type JobWorkSession = WorkSession & { clockIn: TimeEntry };

/** The job's work sessions of every person among its entries, newest first. */
export function collectJobWorkSessions(timeEntries: readonly TimeEntry[], jobId: string): JobWorkSession[] {
  return [...Map.groupBy(timeEntries, (entry) => entry.userId).values()]
    .flatMap((entries) => calculateWorkSessions(entries))
    .filter((session): session is JobWorkSession => session.clockIn !== null && session.jobId === jobId)
    .sort((a, b) => new Date(b.clockIn.timestamp).getTime() - new Date(a.clockIn.timestamp).getTime());
}
