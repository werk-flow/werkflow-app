'use client';

import { memo, useContext, useMemo, type ComponentProps, type ReactElement } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { JobActionsMenu } from '@/components/auftraege/list/job-actions-menu';
import { ProjectActionsMenu } from '@/components/auftraege/list/project-actions-menu';
import { jobDate, NextVisitsContext } from '@/components/auftraege/list/job-date';
import * as display from '@/components/auftraege/list/unified-auftraege-display';
import type {
  UnifiedAuftraegeJobMenuProps,
  UnifiedAuftraegeProjectMenuProps,
} from '@/components/auftraege/list/unified-auftraege-row-cells';
import { UnifiedAuftraegeEmptyState } from '@/components/auftraege/list/unified-auftraege-empty-state';
import { WorkLists, WorkResults } from './embedded-work-layout';
import { RecordRow } from '@/components/shared/record-rows';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { LiveDot } from '@/components/ui/live-dot';
import { useActiveJobs } from '@/hooks/use-active-jobs';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import {
  calculateTrafficLightFromCounts,
  getJobDisplayTitle,
  getProjectDisplayTitle,
  progressJobCount,
  type Job,
  type ProjectWithDetails,
} from '@/lib/jobs/types';
import { memoPropsEqual, sameFields, sameRecords, sameItems } from '@/lib/ui/memo-equality';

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
import {
  resolveAuftraegeSortColumn,
  AUFTRAEGE_VISIBLE_COLUMN_LABELS,
  type AuftraegeColumnId,
} from '@/lib/jobs/auftraege-table-columns';
import { EMPTY_FILTER_STATE, type SortColumn } from '@/lib/jobs/unified-list';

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

/** The record has no column headings. Pick a column here, or press the current one to reverse it. */
function WorkSort({
  visibleColumns,
  sortColumn,
  sortDirection,
  onSort,
  isArchive,
}: Omit<Controls, 'filter'> & Pick<TableProps, 'visibleColumns' | 'isArchive'>) {
  const columns = visibleColumns.filter(
    (id): id is SortColumn => id !== 'mitarbeiter' && id !== 'kunde' && !(isArchive && id === 'status'),
  );
  // Hidden while empty: no visible column can change the order.
  if (!columns.length) return null;
  const Arrow = sortDirection === 'asc' ? ArrowUp : ArrowDown;
  const order = sortDirection === 'asc' ? 'aufsteigend' : 'absteigend';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon"
          variant="outline"
          label={`Sortieren: ${AUFTRAEGE_VISIBLE_COLUMN_LABELS[sortColumn]}, ${order}`}
        >
          <Arrow />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {columns.map((column) => (
          <DropdownMenuItem key={column} onSelect={() => onSort(column)}>
            {AUFTRAEGE_VISIBLE_COLUMN_LABELS[column]}
            {column === sortColumn && <Arrow aria-hidden />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type WorkProps = Pick<SharedTableProps, 'clientMap' | 'visibleColumns' | 'isAdminOrManager'> &
  Pick<UnifiedAuftraegeJobMenuProps, 'members' | 'onJobUpdated' | 'onJobDeleted'> &
  Pick<UnifiedAuftraegeProjectMenuProps, 'onProjectUpdated' | 'onProjectDeleted'> & {
    jobAssignmentMap: Record<string, string[]>;
    entries: TableProps['entries'];
  };

type RowProps = Pick<
  WorkProps,
  'visibleColumns' | 'isAdminOrManager' | 'members' | 'onJobUpdated' | 'onJobDeleted'
> & {
  record: Job | ProjectWithDetails;
  parent?: ProjectWithDetails;
  clientName: string;
  people: string;
  active: boolean;
} & Partial<Pick<UnifiedAuftraegeProjectMenuProps, 'jobs' | 'onProjectUpdated' | 'onProjectDeleted'>>;

function workStatus({
  record,
  active,
  visibleColumns,
}: Pick<RowProps, 'record' | 'active' | 'visibleColumns'>) {
  const { pill, source, priority } = display.workState(record);
  const status = visibleColumns.includes('status');
  return (
    <div className="grid gap-1 whitespace-nowrap">
      <div className="flex flex-wrap items-center gap-2">
        {status && pill}
        {status && source && <span className="text-xs text-muted-foreground">{source}</span>}
        {visibleColumns.includes('prioritaet') && priority}
        {active && <LiveDot />}
      </div>
      {status &&
        !('jobNumber' in record) &&
        display.projectProgress(
          record,
          calculateTrafficLightFromCounts(record, progressJobCount(record), record.completedJobCount),
        )}
    </div>
  );
}

const WorkRow = memo(
  function WorkRow({
    record,
    parent,
    clientName,
    people,
    active,
    visibleColumns,
    isAdminOrManager,
    members,
    jobs,
    onJobUpdated,
    onJobDeleted,
    onProjectUpdated,
    onProjectDeleted,
  }: RowProps) {
    const job = 'jobNumber' in record;
    const visits = useContext(NextVisitsContext);
    const visit = job ? visits?.[record.id] : undefined;
    const show = (column: AuftraegeColumnId) => visibleColumns.includes(column);
    const href = job ? jobDetailHref(record, parent) : projectDetailHref(record);
    const title = job ? getJobDisplayTitle(record) : getProjectDisplayTitle(record);
    const number = job ? record.jobNumber : record.projectNumber;
    const words = [
      show('bezeichnung') && title,
      show('nr') && number,
      record.parkingReason,
      show('mitarbeiter') && people,
      job && record.location,
    ].filter((word): word is string => Boolean(word));

    const date = job ? jobDate({ job: record, visit, empty: '—' }) : (display.projectDates(record) ?? '—');
    // Keep the separator of a timed span inside the date column on a phone.
    const span = visit && visit.date !== visit.endDate && visit.startAt;
    return (
      <RecordRow
        kind="dated"
        date={null}
        dateContent={show('datum') && (span ? <span className="text-xs md:text-action">{date}</span> : date)}
        title={words[0] ?? 'Öffnen'}
        longTitle
        meta={words.slice(1).join(' · ')}
        link={{
          href,
          prefetch: false,
          ...(!show('bezeichnung') && !show('nr') && { 'aria-label': `${words[0] ?? 'Öffnen'}: ${title}` }),
        }}
        status={workStatus({ record, active, visibleColumns })}
        actions={
          isAdminOrManager &&
          (job ? (
            <JobActionsMenu
              job={record}
              knownProject={parent}
              detailHref={href}
              clientName={clientName}
              members={members}
              onJobUpdated={onJobUpdated}
              onJobDeleted={onJobDeleted}
            />
          ) : (
            <ProjectActionsMenu
              project={record}
              detailHref={href}
              clientName={clientName}
              jobs={jobs ?? []}
              onProjectUpdated={onProjectUpdated}
              onProjectDeleted={onProjectDeleted}
            />
          ))
        }
      />
    );
  },
  memoPropsEqual<RowProps>({
    // The route rebuilds these flat records and lists on refresh.
    record: (a, b) => sameFields<Job | ProjectWithDetails>(a.record, b.record),
    parent: (a, b) => sameFields(a.parent, b.parent),
    jobs: (a, b) => a.jobs === b.jobs || (!!a.jobs && !!b.jobs && sameRecords(a.jobs, b.jobs)),
    members: (a, b) => sameRecords(a.members, b.members),
    visibleColumns: (a, b) => sameItems(a.visibleColumns, b.visibleColumns),
  }),
);

/** One dated row for a job, a project and each of the jobs inside it. The menu sits outside the link. */
function CustomerWorkRows({
  entries,
  jobAssignmentMap,
  clientMap,
  onProjectUpdated,
  onProjectDeleted,
  ...row
}: WorkProps) {
  const { activeJobIds } = useActiveJobs();
  const lookup = useMemo(() => display.buildMemberLookup(row.members), [row.members]);
  const jobs = entries.flatMap((entry) => (entry.type === 'project' ? entry.childJobs : [entry.job]));
  const people = (assigned: Job[]) =>
    [...new Set(assigned.flatMap((job) => jobAssignmentMap[job.id] ?? []))]
      .map((id) => {
        const member = lookup.get(id);
        return member ? `${member.firstName} ${member.lastName}`.trim() : 'Unbekannt';
      })
      .join(', ');
  const jobRow = (job: Job, parent?: ProjectWithDetails) => (
    <li key={job.id}>
      <WorkRow
        {...row}
        record={job}
        {...(parent && { parent })}
        people={people([job])}
        active={activeJobIds.has(job.id)}
        clientName={clientMap[job.clientId ?? parent?.clientId ?? ''] ?? '—'}
      />
    </li>
  );
  return (
    <ul className="divide-y border-y">
      {entries.map((entry) => {
        if (entry.type === 'standalone-job') return jobRow(entry.job);
        const { project, childJobs } = entry;
        const count = childJobs.length;
        return (
          <li key={project.id}>
            <WorkRow
              {...row}
              record={project}
              jobs={jobs}
              people={people(childJobs)}
              active={childJobs.some((job) => activeJobIds.has(job.id))}
              clientName={clientMap[project.clientId ?? ''] ?? '—'}
              onProjectUpdated={onProjectUpdated}
              onProjectDeleted={onProjectDeleted}
            />
            {count > 0 && (
              <FormDisclosure
                className="md:pb-3"
                label={`${count} ${count === 1 ? 'Auftrag' : 'Aufträge'} im Projekt`}
              >
                <ul className="ml-2 divide-y border-l pl-4">
                  {childJobs.map((job) => jobRow(job, project))}
                </ul>
              </FormDisclosure>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Search and filter in one line, then the work. A list opens only with entries, so an empty one is narrowed. */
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
  const resetFilters = () => {
    filter.onSearchChange('');
    filter.onFiltersChange(EMPTY_FILTER_STATE);
    onReset?.();
  };
  const { visibleColumns, members = [], jobAssignmentMap = {}, isAdminOrManager } = tableProps;
  const column = resolveAuftraegeSortColumn(sortColumn, visibleColumns);
  const bar = <FilterBar {...filter} members={members} />;
  if (filter.listOf === 'client')
    return (
      <WorkResults>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">{bar}</div>
          <WorkSort {...sort} visibleColumns={visibleColumns} sortColumn={column} isArchive={isArchive} />
        </div>
        {entries.length ? (
          <CustomerWorkRows
            {...tableProps}
            entries={entries}
            members={members}
            jobAssignmentMap={jobAssignmentMap}
          />
        ) : (
          <UnifiedAuftraegeEmptyState
            isArchive={isArchive}
            isAdminOrManager={isAdminOrManager}
            resetFilters={resetFilters}
            createAction={undefined}
          />
        )}
      </WorkResults>
    );
  return (
    <WorkResults>
      {bar}
      <UnifiedAuftraegeTable
        {...tableProps}
        {...sort}
        entries={entries}
        isArchive={isArchive}
        sortColumn={column}
        resetFilters={resetFilters}
      />
    </WorkResults>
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
    <WorkLists>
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
    </WorkLists>
  );
}
