import { shownDays, type NextVisits, type ShownDays } from '@/lib/jobs/shown-date';
import type { FilterState, UnifiedListEntry } from '@/lib/jobs/unified-list';

/**
 * Applies the filter-bar dropdowns (entry type, clients, employees, date range)
 * to unified list entries. A project matches a client or employee through its
 * own client or any child job. A job matches the range with any day its row
 * shows. With visits a project matches through its jobs' days too. Entries
 * without a date pass. „Ohne Termin“ keeps only those: a job without a planned
 * date, a project without a planned start.
 */
export function applyDropdownFilters(
  entries: UnifiedListEntry[],
  filters: FilterState,
  jobAssignmentMap: Record<string, string[]>,
  visits?: NextVisits,
): UnifiedListEntry[] {
  let result = entries;

  if (filters.entryType === 'jobs') {
    result = result.filter((e) => e.type === 'standalone-job');
  } else if (filters.entryType === 'projekte') {
    result = result.filter((e) => e.type === 'project');
  }

  if (filters.clientIds.length > 0) {
    const clientSet = new Set(filters.clientIds);
    result = result.filter((e) => {
      if (e.type === 'standalone-job') return e.job.clientId ? clientSet.has(e.job.clientId) : false;
      return (
        (e.project.clientId && clientSet.has(e.project.clientId)) ||
        e.childJobs.some((j) => j.clientId && clientSet.has(j.clientId))
      );
    });
  }

  if (filters.employeeIds.length > 0) {
    const employeeSet = new Set(filters.employeeIds);
    result = result.filter((e) => {
      if (e.type === 'standalone-job') {
        const assigned = jobAssignmentMap[e.job.id] ?? [];
        return assigned.some((uid) => employeeSet.has(uid));
      }
      return e.childJobs.some((j) => {
        const assigned = jobAssignmentMap[j.id] ?? [];
        return assigned.some((uid) => employeeSet.has(uid));
      });
    });
  }

  if (filters.undated) {
    result = result.filter((e) =>
      e.type === 'standalone-job' ? !e.job.plannedDate : !e.project.plannedStartDate,
    );
  } else if (filters.dateFrom || filters.dateTo) {
    result = result.filter((e) => {
      const days = entryDays(e, visits);
      return (
        days.length === 0 ||
        days.some(
          ({ first, last }) =>
            (!filters.dateFrom || last >= filters.dateFrom) && (!filters.dateTo || first <= filters.dateTo),
        )
      );
    });
  }

  return result;
}

function entryDays(entry: UnifiedListEntry, visits: NextVisits | undefined): ShownDays[] {
  if (entry.type === 'standalone-job') return [shownDays(entry.job, visits)].filter((days) => days !== null);
  const start = entry.project.plannedStartDate;
  return [
    start ? { first: start, last: start } : null,
    ...(visits ? entry.childJobs.map((job) => shownDays(job, visits)) : []),
  ].filter((days) => days !== null);
}
