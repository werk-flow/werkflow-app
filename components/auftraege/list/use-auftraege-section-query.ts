'use client';

import { useState } from 'react';

import type { useListNavigation } from '@/hooks/use-list-navigation';
import type { JobListPagination, JobListQueries, JobListQuery, JobListSection } from '@/lib/jobs/list-page';
import { EMPTY_FILTER_STATE, type FilterState, type SortColumn } from '@/lib/jobs/unified-list';

type AuftraegeSectionQueryOptions = {
  section: JobListSection;
  /** Server-paged lists keep search, filters and sort in the URL; the local state bridges a pending navigation. */
  pagination: Pick<JobListPagination, 'queries'> | undefined;
  navigation: ReturnType<typeof useListNavigation>;
  /** The direction a newly chosen sort column starts with. */
  firstSortDirection: 'asc' | 'desc';
};

export type AuftraegeSectionQuery = ReturnType<typeof useAuftraegeSectionQuery>;

/** The dropdown filters of a section's URL query. */
function filterStateOf(query: JobListQueries[JobListSection]): FilterState {
  return {
    clientIds: query.clientIds,
    employeeIds: query.employeeIds,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
    undated: query.undated ?? false,
    entryType: query.entryType,
  };
}

/** The same filters as URL values; a filter that is off leaves the URL. */
function filterParams(filters: FilterState): Record<string, string | null> {
  return {
    clients: filters.clientIds.join(','),
    employees: filters.employeeIds.join(','),
    from: filters.dateFrom,
    to: filters.dateTo,
    undated: filters.undated ? '1' : null,
    type: filters.entryType === 'alle' ? null : filters.entryType,
  };
}

/**
 * What the person chose, shown while its navigation is pending. A settled URL replaces it, also one a link
 * or „Zurück“ set, so the next pending navigation starts from what the list shows.
 */
function useBridgedState<Value>(
  initial: Value,
  settled: Value | undefined,
  matches: (value: Value) => boolean,
): [Value, (value: Value) => void] {
  const [value, setValue] = useState(initial);
  if (settled === undefined || matches(value)) return [value, setValue];
  setValue(settled);
  return [settled, setValue];
}

/** Search, dropdown filters and sort of one list section (active, parked or archived). */
function useAuftraegeSectionQuery({
  section,
  pagination,
  navigation,
  firstSortDirection,
}: AuftraegeSectionQueryOptions) {
  const query = pagination?.queries[section];
  // The URL is the authority once its navigation has settled.
  const settled = query && !navigation.busy ? query : undefined;
  // The URL's search is trimmed; the field keeps the space the person is about to type on from.
  const [search, setSearch] = useBridgedState(
    query?.search ?? '',
    settled?.search,
    (value) => value.trim() === settled?.search,
  );
  const [filters, setFilters] = useBridgedState<FilterState>(
    query ? filterStateOf(query) : EMPTY_FILTER_STATE,
    settled && filterStateOf(settled),
    (value) => settled !== undefined && JSON.stringify(value) === JSON.stringify(filterStateOf(settled)),
  );
  const [sortColumn, setSortColumn] = useBridgedState<SortColumn>(
    query?.sort ?? 'datum',
    settled?.sort,
    (value) => value === settled?.sort,
  );
  const [sortDirection, setSortDirection] = useBridgedState<'asc' | 'desc'>(
    query?.direction ?? 'desc',
    settled?.direction,
    (value) => value === settled?.direction,
  );

  function navigate(changes: Record<string, string | number | null>, delay = 0): void {
    navigation.navigate(
      Object.fromEntries(
        Object.entries({ page: 1, ...changes }).map(([key, value]) => [`${section}_${key}`, value]),
      ),
      delay,
    );
  }

  function changeSearch(value: string): void {
    setSearch(value);
    if (pagination) navigate({ q: value }, 250);
  }

  function changeFilters(value: FilterState): void {
    setFilters(value);
    if (pagination) navigate(filterParams(value));
  }

  function changeSort(column: SortColumn): void {
    const reversed = sortDirection === 'asc' ? 'desc' : 'asc';
    const direction = column === sortColumn ? reversed : firstSortDirection;
    setSortColumn(column);
    setSortDirection(direction);
    if (pagination) navigate({ sort: column, direction });
  }

  /** Clears the section's search and dropdown filters at once; the sort stays. */
  function resetFilters(): void {
    setSearch('');
    setFilters(EMPTY_FILTER_STATE);
    if (pagination) navigate({ q: null, ...filterParams(EMPTY_FILTER_STATE) });
  }

  return {
    search,
    filters,
    sortColumn,
    sortDirection,
    changeSearch,
    changeFilters,
    changeSort,
    resetFilters,
    navigate,
  };
}

/** The three sections of the list, with the active list's status tab and the archive, which starts closed. */
export function useAuftraegeSections(
  pagination: Pick<JobListPagination, 'queries'> | undefined,
  navigation: ReturnType<typeof useListNavigation>,
) {
  const shared = { pagination, navigation };
  const activeQuery = useAuftraegeSectionQuery({ ...shared, section: 'active', firstSortDirection: 'asc' });
  const parkedQuery = useAuftraegeSectionQuery({ ...shared, section: 'parked', firstSortDirection: 'desc' });
  const archivedQuery = useAuftraegeSectionQuery({
    ...shared,
    section: 'archived',
    firstSortDirection: 'desc',
  });
  const queries = pagination?.queries;
  const settled = navigation.busy ? undefined : queries;
  const [activeStatus, setActiveStatus] = useBridgedState(
    queries?.active.status ?? 'alle',
    settled?.active.status,
    (value) => value === settled?.active.status,
  );
  const [archiveOpen, setArchiveOpen] = useBridgedState(
    queries?.archived.enabled ?? false,
    settled?.archived.enabled,
    (value) => value === settled?.archived.enabled,
  );

  function changeActiveStatus(status: JobListQuery['status']): void {
    setActiveStatus(status);
    if (pagination) activeQuery.navigate({ status });
  }

  function toggleArchive(): void {
    setArchiveOpen(!archiveOpen);
    if (pagination) archivedQuery.navigate({ open: archiveOpen ? null : '1' });
  }

  return {
    activeQuery,
    parkedQuery,
    archivedQuery,
    activeStatus,
    changeActiveStatus,
    archiveOpen,
    toggleArchive,
  };
}
