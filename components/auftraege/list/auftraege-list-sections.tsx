'use client';

import { StaleWorkList } from '../shared/stale-work-list';
import { useContext, useMemo, type ComponentProps, type ReactNode, type Ref } from 'react';
import { ChevronRight } from 'lucide-react';

import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPagination } from '@/components/shared/list-pagination';
import { ListPageToolbar } from '@/components/shared/list-toolbar';
import { PageActionButton } from '@/components/shared/page-action';
import { PlainButton } from '@/components/ui/plain-button';
import { retainPageEntries, type JobListPagination, type JobListSection } from '@/lib/jobs/list-page';
import { resolveAuftraegeSortColumn } from '@/lib/jobs/auftraege-table-columns';
import {
  EMPTY_FILTER_STATE,
  countActiveFilters,
  getEntryUnifiedStatus,
  matchesSearch,
  sortUnifiedEntries,
  type UnifiedListEntry,
} from '@/lib/jobs/unified-list';
import { cn } from '@/lib/utils';
import { applyDropdownFilters } from '@/lib/jobs/dropdown-filters';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import type { AuftraegeActiveStatusFilter } from './auftraege-list-filters';
import { JOB_SEARCH_PLACEHOLDER } from './job-list-frame';
import { UnifiedAuftraegeTable } from './unified-auftraege-table';
import type { AuftraegeSectionQuery } from './use-auftraege-section-query';
import { useJobListFilters } from './use-job-list-filters';

/** The active entries per status, over the whole section and not only the shown page. */
export function activeStatusCounts(
  rawActive: UnifiedListEntry[],
  pagination: JobListPagination | undefined,
): Record<AuftraegeActiveStatusFilter, number> {
  if (pagination) return pagination.pages.active.statusCounts;
  const statuses = rawActive.map(getEntryUnifiedStatus);
  const count = (status: AuftraegeActiveStatusFilter) => statuses.filter((entry) => entry === status).length;
  return {
    alle: rawActive.length,
    not_started: count('not_started'),
    in_progress: count('in_progress'),
    interrupted: count('interrupted'),
  };
}

type AuftraegeCollapsibleSectionProps = {
  title: string;
  count: number;
  expanded: boolean;
  onToggle: () => void;
  headingRef?: Ref<HTMLButtonElement> | undefined;
  children: ReactNode;
};

/** A secondary list section (Parkplatz, Archiv) behind a disclosure heading, which also names it. */
export function AuftraegeCollapsibleSection({
  title,
  count,
  expanded,
  onToggle,
  headingRef,
  children,
}: AuftraegeCollapsibleSectionProps) {
  return (
    <section aria-label={title}>
      {/* The heading wraps the button: a heading inside a button loses its heading role. */}
      <h2 className="mb-3">
        <PlainButton
          ref={headingRef}
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex items-center gap-2 group"
        >
          <ChevronRight
            className={cn(
              'size-5 text-muted-foreground transition-transform duration-200',
              expanded && 'rotate-90',
            )}
          />
          <span className="text-base font-semibold sm:text-lg text-muted-foreground group-hover:text-foreground transition-colors">
            {title}
          </span>
          <span className="text-xs font-semibold tabular-nums text-muted-foreground">({count})</span>
        </PlainButton>
      </h2>

      {expanded && children}
    </section>
  );
}

/** One section's filters as the list page places them: a row, a phone sheet and the removable chips. */
export function useJobListFilterSlots(
  query: AuftraegeSectionQuery,
  members: OrgMemberOption[],
  offersUndated = false,
) {
  const key = useContext(StaleWorkList) ? 'stale' : 'current';
  const filters = useJobListFilters({
    filters: query.filters,
    onChange: query.changeFilters,
    members,
    offersUndated,
  });
  return {
    phoneFilter: <ListFilterSheet key={key} filters={filters} />,
    filters: <ListFilters key={key} filters={filters} />,
    chips: <ListFilterChips filters={filters} onReset={() => query.changeFilters(EMPTY_FILTER_STATE)} />,
  };
}

/** The search and the filters of a secondary section, bound to that section's query. */
export function SecondaryJobListToolbar({
  title,
  query,
  members,
}: {
  title: string;
  query: AuftraegeSectionQuery;
  members: OrgMemberOption[];
}) {
  return (
    <ListPageToolbar
      filtersBelowSearch
      search={{
        label: `${title} durchsuchen`,
        placeholder: JOB_SEARCH_PLACEHOLDER,
        value: query.search,
        onChange: query.changeSearch,
      }}
      {...useJobListFilterSlots(query, members)}
    />
  );
}

type AuftraegeSectionTableProps = Pick<
  ComponentProps<typeof UnifiedAuftraegeTable>,
  | 'preview'
  | 'clientMap'
  | 'isAdminOrManager'
  | 'members'
  | 'visibleColumns'
  | 'rowFeedback'
  | 'onJobUpdated'
  | 'onJobDeleteRequested'
  | 'onProjectUpdated'
  | 'onProjectDeleteRequested'
> & {
  section: JobListSection;
  paginationLabel: string;
  /** The section's entries before search, filters and sort. */
  rawEntries: UnifiedListEntry[];
  query: AuftraegeSectionQuery;
  /** Only the active section filters by status. */
  statusFilter?: AuftraegeActiveStatusFilter | undefined;
  /** Clears search, filters and, in the active section, the status. */
  onResetFilters: () => void;
  isArchive?: boolean | undefined;
  jobAssignmentMap: Record<string, string[]>;
  pagination: JobListPagination | undefined;
  navigationBusy: boolean;
  initialIds: Set<string>;
  localPendingIds: Set<string>;
};

type AuftraegeSectionEntriesInput = Pick<
  AuftraegeSectionTableProps,
  | 'section'
  | 'rawEntries'
  | 'query'
  | 'jobAssignmentMap'
  | 'pagination'
  | 'initialIds'
  | 'localPendingIds'
  | 'clientMap'
  | 'visibleColumns'
> & {
  statusFilter: AuftraegeActiveStatusFilter;
};

/** The section's shown entries: the server page, or status pills -> search -> dropdown filters -> sort. */
export function useAuftraegeSectionEntries({
  section,
  rawEntries,
  query,
  statusFilter,
  jobAssignmentMap,
  pagination,
  initialIds,
  localPendingIds,
  clientMap,
  visibleColumns,
}: AuftraegeSectionEntriesInput) {
  const { search, filters, sortColumn, sortDirection } = query;

  return useMemo(() => {
    if (pagination) {
      return retainPageEntries(
        rawEntries,
        pagination.pages[section].entries.map((entry) => entry.id),
        initialIds,
        localPendingIds,
      );
    }
    const effectiveSortColumn = resolveAuftraegeSortColumn(sortColumn, visibleColumns);
    let result = rawEntries;
    if (statusFilter !== 'alle') {
      result = result.filter((e) => getEntryUnifiedStatus(e) === statusFilter);
    }
    if (search) {
      result = result.filter((e) => matchesSearch(e, search, clientMap));
    }
    result = applyDropdownFilters(result, filters, jobAssignmentMap);
    result = sortUnifiedEntries(result, effectiveSortColumn, sortDirection, clientMap);
    return result;
  }, [
    rawEntries,
    statusFilter,
    search,
    filters,
    sortColumn,
    sortDirection,
    clientMap,
    jobAssignmentMap,
    visibleColumns,
    pagination,
    section,
    initialIds,
    localPendingIds,
  ]);
}

/** The assigned users of every project on the server pages; empty for a list held in the client. */
function pagedProjectAssignmentMap(pagination: JobListPagination | undefined) {
  return Object.fromEntries(
    pagination
      ? Object.values(pagination.pages).flatMap((page) =>
          page.entries
            .filter((entry) => entry.type === 'project')
            .map((entry) => [entry.id, entry.assignedUserIds]),
        )
      : [],
  );
}

type SectionProps = Pick<
  AuftraegeSectionTableProps,
  'section' | 'paginationLabel' | 'rawEntries' | 'query' | 'statusFilter' | 'onResetFilters' | 'isArchive'
>;

export function AuftraegeSectionTable({
  table,
  ...props
}: SectionProps & { table: Omit<AuftraegeSectionTableProps, keyof SectionProps> }) {
  const values = { ...table, ...props, statusFilter: props.statusFilter ?? 'alle' };
  const entries = useAuftraegeSectionEntries(values);
  return (
    <FilteredTable
      table={values}
      entries={entries}
      paginationLabel={props.paginationLabel}
      onResetFilters={props.onResetFilters}
    />
  );
}

/** The preview and the active table share exactly the entries that made it through the filters. */
export function FilteredTable({
  entries,
  preview,
  table,
  paginationLabel,
  onResetFilters,
}: Pick<AuftraegeSectionTableProps, 'paginationLabel' | 'onResetFilters' | 'preview'> & {
  table: Omit<AuftraegeSectionTableProps, 'paginationLabel' | 'onResetFilters'>;
  entries: UnifiedListEntry[];
}) {
  const {
    section,
    query,
    statusFilter = 'alle',
    isArchive = false,
    jobAssignmentMap,
    pagination,
    navigationBusy,
    clientMap,
    isAdminOrManager,
    members,
    visibleColumns,
    rowFeedback,
    onJobUpdated,
    onJobDeleteRequested,
    onProjectUpdated,
    onProjectDeleteRequested,
  } = table;
  const { search, filters, sortColumn, sortDirection } = query;

  return (
    <>
      <UnifiedAuftraegeTable
        pagedChildren={Boolean(pagination)}
        projectAssignmentMap={pagedProjectAssignmentMap(pagination)}
        entries={entries}
        preview={preview}
        resetFilters={
          statusFilter !== 'alle' || Boolean(search) || countActiveFilters(filters) > 0
            ? onResetFilters
            : undefined
        }
        clientMap={clientMap}
        isAdminOrManager={isAdminOrManager}
        sortColumn={resolveAuftraegeSortColumn(sortColumn, visibleColumns)}
        sortDirection={sortDirection}
        onSort={query.changeSort}
        isArchive={isArchive}
        createAction={<PageActionButton variant="outline">Ersten Auftrag erstellen</PageActionButton>}
        jobAssignmentMap={jobAssignmentMap}
        members={members}
        visibleColumns={visibleColumns}
        rowFeedback={rowFeedback}
        onJobUpdated={onJobUpdated}
        onJobDeleteRequested={onJobDeleteRequested}
        onProjectUpdated={onProjectUpdated}
        onProjectDeleteRequested={onProjectDeleteRequested}
      />
      {pagination && (
        <ListPagination
          label={paginationLabel}
          page={pagination.queries[section].page}
          total={pagination.pages[section].total}
          busy={navigationBusy}
          onPageChange={(page) => query.navigate({ page })}
        />
      )}
    </>
  );
}
