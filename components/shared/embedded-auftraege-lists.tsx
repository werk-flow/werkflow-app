'use client';

import type { ComponentProps, ReactElement } from 'react';

import { FilterBar } from '@/components/auftraege/list/filter-bar';
import type { ListOwner } from '@/components/auftraege/list/filter-bar-fields';
import { UnifiedAuftraegeEmptyState } from '@/components/auftraege/list/unified-auftraege-empty-state';
import { WorkRows } from '@/components/auftraege/list/work-rows';
import { WorkStatusTabs } from '@/components/auftraege/list/work-status-tabs';
import type {
  EmbeddedAuftraegeListState,
  useEmbeddedAuftraegeEntries,
} from '@/components/shared/use-embedded-auftraege-state';
import { EmptyState } from '@/components/ui/empty-state';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { getVisibleSortableColumns, resolveAuftraegeSortColumn } from '@/lib/jobs/auftraege-table-columns';
import { EMPTY_FILTER_STATE } from '@/lib/jobs/unified-list';

type RowProps = Omit<ComponentProps<typeof WorkRows>, 'entries' | 'isArchive'>;
type FilterProps = Pick<
  ComponentProps<typeof FilterBar>,
  'searchQuery' | 'onSearchChange' | 'filters' | 'onFiltersChange' | 'listOf'
>;
type SortProps = Omit<NonNullable<ComponentProps<typeof FilterBar>['sort']>, 'columns'>;
type Controls = { filter: FilterProps; sort: SortProps };

/** Search and filter in one line, then the rows. A list opens only with entries, so an empty one is narrowed. */
function WorkList({
  entries,
  isArchive = false,
  rows,
  filter,
  sort,
  onReset,
}: {
  entries: ComponentProps<typeof WorkRows>['entries'];
  isArchive?: boolean;
  rows: RowProps;
  onReset?: () => void;
} & Controls) {
  const { visibleColumns, hideClientColumn, members } = rows;
  const columns = getVisibleSortableColumns(visibleColumns).filter(
    (column) => !(hideClientColumn && column === 'kunde'),
  );
  return (
    <div className="grid min-w-0 gap-2">
      <FilterBar
        {...filter}
        members={members}
        sort={{ ...sort, columns, column: resolveAuftraegeSortColumn(sort.column, visibleColumns) }}
      />
      {entries.length > 0 ? (
        <WorkRows {...rows} entries={entries} isArchive={isArchive} />
      ) : (
        <UnifiedAuftraegeEmptyState
          resetFilters={() => {
            filter.onSearchChange('');
            filter.onFiltersChange(EMPTY_FILTER_STATE);
            onReset?.();
          }}
          isArchive={isArchive}
          isAdminOrManager={rows.isAdminOrManager}
          createAction={undefined}
        />
      )}
    </div>
  );
}

/** Each list keeps a search, filters and an order of its own. */
function listControls(
  state: EmbeddedAuftraegeListState,
  listOf: ListOwner,
): Record<'active' | 'parked' | 'archived', Controls> {
  return {
    active: {
      filter: {
        listOf,
        searchQuery: state.activeSearch,
        onSearchChange: state.setActiveSearch,
        filters: state.activeFilters,
        onFiltersChange: state.setActiveFilters,
      },
      sort: {
        column: state.activeSortCol,
        onColumnChange: state.setActiveSortCol,
        direction: state.activeSortDir,
        onDirectionChange: state.setActiveSortDir,
      },
    },
    parked: {
      filter: {
        listOf,
        searchQuery: state.parkplatzSearch,
        onSearchChange: state.setParkplatzSearch,
        filters: state.parkplatzFilters,
        onFiltersChange: state.setParkplatzFilters,
      },
      sort: {
        column: state.parkplatzSortCol,
        onColumnChange: state.setParkplatzSortCol,
        direction: state.parkplatzSortDir,
        onDirectionChange: state.setParkplatzSortDir,
      },
    },
    archived: {
      filter: {
        listOf,
        searchQuery: state.archiveSearch,
        onSearchChange: state.setArchiveSearch,
        filters: state.archiveFilters,
        onFiltersChange: state.setArchiveFilters,
      },
      sort: {
        column: state.archiveSortCol,
        onColumnChange: state.setArchiveSortCol,
        direction: state.archiveSortDir,
        onDirectionChange: state.setArchiveSortDir,
      },
    },
  };
}

type EmbeddedAuftraegeListsProps = {
  listState: EmbeddedAuftraegeListState;
  entries: ReturnType<typeof useEmbeddedAuftraegeEntries>;
  /** What an empty list offers next. */
  nextStep: { action: ReactElement } | { nextStep: string };
  rows: RowProps;
  listOf: ListOwner;
};

/** The unfinished work with its status tabs, then the Parkplatz and the Archiv behind a line each. */
export function EmbeddedAuftraegeLists({
  listState,
  entries,
  nextStep,
  rows,
  listOf,
}: EmbeddedAuftraegeListsProps) {
  const { rawParked, rawArchived, activeStatusCounts } = entries;
  const controls = listControls(listState, listOf);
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
            rows={rows}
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
          <WorkList {...controls.parked} entries={entries.filteredParked} rows={rows} />
        </FormDisclosure>
      )}
      {rawArchived.length > 0 && (
        <FormDisclosure label={`Archiv (${rawArchived.length})`}>
          <WorkList {...controls.archived} entries={entries.filteredArchived} rows={rows} isArchive />
        </FormDisclosure>
      )}
    </div>
  );
}
