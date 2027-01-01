import type { LiveClockState } from '@werkflow/domain/clock-state';
import type { RealtimeChangeEvent } from '@/lib/realtime/events';
import { isUuid } from '@/lib/validation/uuid';

/**
 * Which Realtime events the clock-state provider must re-read for. The
 * state depends on the caller's own time rows and on exactly one job: the
 * running session's, or on a break the one it interrupted.
 */
export type ClockStateEvent = {
  table: string;
  eventType?: RealtimeChangeEvent['eventType'];
  new: Record<string, unknown> | null;
  old: Record<string, unknown> | null;
};

/**
 * Whether a time correction request's event can change the time of one of
 * `userIds`: its subject or its requester is one of them. A manager receives
 * every request of the organization, so a view of one person's time re-reads
 * only for that person's requests, in proportion to their pending work. A
 * payload that lacks either person (a deletion notice, a partial row) is
 * read, never guessed.
 * Events of every other table pass.
 */
export function isCorrectionEventFor(event: ClockStateEvent, userIds: readonly string[]): boolean {
  if (event.table !== 'time_correction_requests') return true;
  const row = event.new ?? event.old;
  const subject = row?.subject_user_id;
  const requester = row?.requested_by;
  // A payload missing either person can't rule the event out: read it.
  if (subject === undefined || requester === undefined) return true;
  return userIds.some((userId) => userId === subject || userId === requester);
}

type ClockJobs = Pick<LiveClockState, 'activeJobId' | 'isOnBreak' | 'resumeActivity'>;

export function isClockStateEventRelevant(
  event: ClockStateEvent,
  clock: ClockJobs | null,
  viewerId: string | null,
): boolean {
  // transition_time_activity starts an employee segment as the person whose clock it is.
  // A segment update can close work on someone else's behalf, so always read it.
  if (
    event.table === 'time_sessions' ||
    (event.table === 'time_segments' &&
      event.eventType === 'INSERT' &&
      event.new?.start_source === 'employee')
  ) {
    const person = event.table === 'time_sessions' ? event.new?.user_id : event.new?.started_by;
    return (
      !viewerId ||
      !isUuid(viewerId) ||
      typeof person !== 'string' ||
      !isUuid(person) ||
      person.toLowerCase() === viewerId.toLowerCase()
    );
  }
  if (event.table === 'time_correction_requests')
    return isCorrectionEventFor(event, viewerId ? [viewerId] : []);
  if (event.table !== 'jobs') return true;
  const row = event.new ?? event.old;
  const rowId = row?.id;
  // A payload without an id is unknown territory: read rather than guess.
  if (rowId === undefined) return true;
  const jobId = clock?.activeJobId ?? clock?.resumeActivity?.jobId ?? null;
  if (jobId !== null) return rowId === jobId;
  // The break may have interrupted a job its person may not clock on now (`readClockJobs`), and the
  // state does not name it: any job may be the one that is open again.
  return clock?.isOnBreak === true && clock.resumeActivity?.allocationKind === 'unallocated';
}
