import { shownDays, type NextVisits } from '@/lib/jobs/shown-date';
import type { FilterState, UnifiedListEntry } from '@/lib/jobs/unified-list';

/**
 * Applies the filter-bar dropdowns (entry type, clients, employees, date range)
 * to unified list entries. A project matches a client or employee through its
 * own client or any child job. A job matches the range with any day its row
 * shows; entries without a date pass it.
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

  if (filters.dateFrom || filters.dateTo) {
    result = result.filter((e) => {
      const start = e.type === 'project' ? e.project.plannedStartDate : null;
      const days = e.type === 'project' ? start && { first: start, last: start } : shownDays(e.job, visits);
      if (!days) return true;
      if (filters.dateFrom && days.last < filters.dateFrom) return false;
      if (filters.dateTo && days.first > filters.dateTo) return false;
      return true;
    });
  }

  return result;
}
