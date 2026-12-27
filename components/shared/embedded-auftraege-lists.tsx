'use client';

import type { ComponentProps, ReactElement } from 'react';

import { FilterBar } from '@/components/auftraege/list/filter-bar';
import type { ListOwner } from '@/components/auftraege/list/filter-bar-fields';
import { UnifiedAuftraegeTable } from '@/components/auftraege/list/unified-auftraege-table';
import { WorkStatusTabs } from '@/components/auftraege/list/work-status-tabs';
import type {
  EmbeddedAuftraegeListState,
  useEmbeddedAuftraegeEntries,
  useEmbeddedAuftraegeSortHandlers,
} from '@/components/shared/use-embedded-auftraege-state';
import { EmptyState } from '@/components/ui/empty-state';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { resolveAuftraegeSortColumn } from '@/lib/jobs/auftraege-table-columns';
import { EMPTY_FILTER_STATE } from '@/lib/jobs/unified-list';

type TableProps = ComponentProps<typeof UnifiedAuftraegeTable>;
type SharedTableProps = Pick<
  TableProps,
  | 'clientMap'
  | 'isAdminOrManager'
  | 'jobAssignmentMap'
  | 'members'
  | 'hideClientColumn'
  | 'visibleColumns'
  | 'onJobUpdated'
  | 'onJobDeleted'
  | 'onProjectUpdated'
  | 'onProjectDeleted'
>;
type FilterProps = Pick<
  ComponentProps<typeof FilterBar>,
  'searchQuery' | 'onSearchChange' | 'filters' | 'onFiltersChange' | 'listOf'
>;
type Controls = { filter: FilterProps } & Pick<TableProps, 'sortColumn' | 'sortDirection' | 'onSort'>;

/** Search and filter in one line, then the table. A list opens only with entries, so an empty one is narrowed. */
function WorkList({
  entries,
  isArchive = false,
  tableProps,
  filter,
  sortColumn,
  onReset,
  ...sort
}: {
  entries: TableProps['entries'];
  isArchive?: boolean;
  tableProps: SharedTableProps;
  onReset?: () => void;
} & Controls) {
  return (
    <div className="min-w-0 space-y-2">
      <FilterBar {...filter} members={tableProps.members ?? []} />
      <UnifiedAuftraegeTable
        {...tableProps}
        {...sort}
        entries={entries}
        isArchive={isArchive}
        sortColumn={resolveAuftraegeSortColumn(sortColumn, tableProps.visibleColumns)}
        resetFilters={() => {
          filter.onSearchChange('');
          filter.onFiltersChange(EMPTY_FILTER_STATE);
          onReset?.();
        }}
      />
    </div>
  );
}

type EmbeddedAuftraegeListsProps = {
  listState: EmbeddedAuftraegeListState;
  entries: ReturnType<typeof useEmbeddedAuftraegeEntries>;
  sortHandlers: ReturnType<typeof useEmbeddedAuftraegeSortHandlers>;
  /** What an empty list offers next. */
  nextStep: { action: ReactElement } | { nextStep: string };
  tableProps: SharedTableProps;
  listOf: ListOwner;
};

/** Each list keeps a search, filters and an order of its own. */
function listControls({
  listState: state,
  sortHandlers,
  listOf,
}: EmbeddedAuftraegeListsProps): Record<'active' | 'parked' | 'archived', Controls> {
  return {
    active: {
      filter: {
        listOf,
        searchQuery: state.activeSearch,
        onSearchChange: state.setActiveSearch,
        filters: state.activeFilters,
        onFiltersChange: state.setActiveFilters,
      },
      sortColumn: state.activeSortCol,
      sortDirection: state.activeSortDir,
      onSort: sortHandlers.handleActiveSort,
    },
    parked: {
      filter: {
        listOf,
        searchQuery: state.parkplatzSearch,
        onSearchChange: state.setParkplatzSearch,
        filters: state.parkplatzFilters,
        onFiltersChange: state.setParkplatzFilters,
      },
      sortColumn: state.parkplatzSortCol,
      sortDirection: state.parkplatzSortDir,
      onSort: sortHandlers.handleParkplatzSort,
    },
    archived: {
      filter: {
        listOf,
        searchQuery: state.archiveSearch,
        onSearchChange: state.setArchiveSearch,
        filters: state.archiveFilters,
        onFiltersChange: state.setArchiveFilters,
      },
      sortColumn: state.archiveSortCol,
      sortDirection: state.archiveSortDir,
      onSort: sortHandlers.handleArchiveSort,
    },
  };
}

/** The unfinished work with its status tabs, then the Parkplatz and the Archiv behind a line each. */
export function EmbeddedAuftraegeLists(props: EmbeddedAuftraegeListsProps) {
  const { listState, entries, nextStep, tableProps } = props;
  const { rawParked, rawArchived, activeStatusCounts } = entries;
  const controls = listControls(props);
  return (
    <div className="min-w-0 space-y-4">
      {activeStatusCounts.alle > 0 ? (
        <>
          <WorkStatusTabs
            value={listState.activeStatusFilter}
            onChange={listState.setActiveStatusFilter}
            counts={activeStatusCounts}
          />
          <WorkList
            {...controls.active}
            entries={entries.filteredActive}
            tableProps={tableProps}
            onReset={() => listState.setActiveStatusFilter('alle')}
          />
        </>
      ) : (
        <EmptyState
          title="Keine offenen Aufträge"
          reason="Alle Aufträge und Projekte sind geparkt oder im Archiv."
          {...nextStep}
        />
      )}
      {rawParked.length > 0 && (
        <FormDisclosure label={`Parkplatz (${rawParked.length})`}>
          <WorkList {...controls.parked} entries={entries.filteredParked} tableProps={tableProps} />
        </FormDisclosure>
      )}
      {rawArchived.length > 0 && (
        <FormDisclosure label={`Archiv (${rawArchived.length})`}>
          <WorkList
            {...controls.archived}
            entries={entries.filteredArchived}
            tableProps={tableProps}
            isArchive
          />
        </FormDisclosure>
      )}
    </div>
  );
}
