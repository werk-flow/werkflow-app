import type { RealtimeChangeEvent } from '@/lib/realtime/events';
import type { SaveEcho } from '@/lib/realtime/save-echoes';

/** What `updatePlanningCalendarEntry` reports about the rows its one transaction wrote. */
export type SavedOccurrence = {
  occurrenceId: string;
  version: number;
  jobId: string | null;
  /** The assignment rows the save replaced; their deletion notices name only these ids. */
  replacedAssignmentIds: readonly string[];
};

/**
 * The echo of one visit save (`update_planning_occurrence`): the occurrence at
 * its new version, the assignment rows it replaced and inserted, and the job
 * and job team it projected the plan onto. Any other row reads, even in the
 * same transaction's millisecond.
 */
export function occurrenceSaveEcho(saved: SavedOccurrence): SaveEcho {
  const replaced = new Set(saved.replacedAssignmentIds);
  const wrote = (event: RealtimeChangeEvent): boolean => {
    const row = event.new;
    if (event.table === 'planning_occurrences') return row?.id === saved.occurrenceId;
    if (event.table === 'planning_occurrence_assignments')
      return row
        ? row.occurrence_id === saved.occurrenceId
        : typeof event.old?.id === 'string' && replaced.has(event.old.id);
    if (saved.jobId === null) return false;
    if (event.table === 'jobs') return row?.id === saved.jobId;
    if (event.table === 'job_assignments') return row?.job_id === saved.jobId;
    return false;
  };
  const names = (event: RealtimeChangeEvent): boolean =>
    event.table === 'planning_occurrences' &&
    event.new?.id === saved.occurrenceId &&
    event.new.version === saved.version;
  return { names, wrote };
}
