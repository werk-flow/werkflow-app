'use client';
import { useListNavigation } from '@/hooks/use-list-navigation';
import type { JobListPagination } from '@/lib/jobs/list-page';

import { useRef, useState, type ComponentProps, type Ref } from 'react';
import { RefreshButton } from '@/components/ui/refresh-button';

import { usePageAction, usePageActionLoader } from '@/components/shared/page-action';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { downloadWorkBillingPartiesSection } from '@/components/auftraege/shared/work-billing-parties-download';
import { UsableContent } from '@/components/shared/usable-content';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import type { UnifiedListEntry } from '@/lib/jobs/unified-list';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import { useLiveAuftraegeData } from '@/hooks/use-live-auftraege-data';
import type { AuftraegeActiveStatusFilter } from './auftraege-list-filters';
import {
  activeStatusCounts,
  AuftraegeCollapsibleSection,
  AuftraegeSectionTable,
  SecondaryJobListToolbar,
  useJobListFilterSlots,
} from './auftraege-list-sections';
import { ActiveJobListFrame, JOB_LIST_REFRESH, ParkedJump } from './job-list-frame';
import { useAuftraegeOptimisticList } from './use-auftraege-optimistic-list';
import { useAuftraegeSectionQuery, type AuftraegeSectionQuery } from './use-auftraege-section-query';

// Only Admin and Büro create work here. The create forms download on the header
// button's intent, so the field worker's cold start never carries them (`lab.field.cold-start`).
const lazyCreateDialogs = lazyDialog(() =>
  import('./auftraege-create-dialogs').then((mod) => mod.AuftraegeCreateDialogs),
);

interface AuftraegeContentProps {
  jobs: Job[];
  projects: ProjectWithDetails[];
  clientMap: Record<string, string>;
  members: OrgMemberOption[];
  jobAssignmentMap: Record<string, string[]>;
  isAdminOrManager: boolean;
  visibleColumns: AuftraegeColumnId[];
  pagination?: JobListPagination;
}

type AuftraegeSectionTableSharedProps = Omit<
  ComponentProps<typeof AuftraegeSectionTable>,
  'section' | 'paginationLabel' | 'rawEntries' | 'query' | 'statusFilter' | 'onResetFilters' | 'isArchive'
>;

/** The search, filters and sort of the three sections, in the URL for a paged list. */
function useAuftraegeSectionQueries(
  pagination: JobListPagination | undefined,
  navigation: ReturnType<typeof useListNavigation>,
) {
  const activeQuery = useAuftraegeSectionQuery({
    section: 'active',
    pagination,
    navigation,
    firstSortDirection: 'asc',
  });
  const parkedQuery = useAuftraegeSectionQuery({
    section: 'parked',
    pagination,
    navigation,
    firstSortDirection: 'desc',
  });
  const archivedQuery = useAuftraegeSectionQuery({
    section: 'archived',
    pagination,
    navigation,
    firstSortDirection: 'desc',
  });
  return { activeQuery, parkedQuery, archivedQuery };
}

type AuftraegeActiveSectionProps = {
  activeStatusFilter: AuftraegeActiveStatusFilter;
  onStatusFilterChange: (status: AuftraegeActiveStatusFilter) => void;
  rawActive: UnifiedListEntry[];
  query: AuftraegeSectionQuery;
  members: OrgMemberOption[];
  parkedCount: number;
  onJumpToParked: () => void;
  sectionTableProps: AuftraegeSectionTableSharedProps;
};

function AuftraegeActiveSection({
  activeStatusFilter,
  onStatusFilterChange,
  rawActive,
  query,
  members,
  parkedCount,
  onJumpToParked,
  sectionTableProps,
}: AuftraegeActiveSectionProps) {
  return (
    <ActiveJobListFrame
      titleId="auftraege-active-title"
      title={
        <h2 id="auftraege-active-title" className="text-base font-semibold sm:text-lg">
          Aktuelle Aufträge und Projekte
        </h2>
      }
      refresh={<RefreshButton label={JOB_LIST_REFRESH} />}
      counts={activeStatusCounts(rawActive, sectionTableProps.pagination)}
      tabs={{ value: activeStatusFilter, onChange: onStatusFilterChange }}
      jump={<ParkedJump count={parkedCount} onJump={onJumpToParked} />}
      search={{ value: query.search, onChange: query.changeSearch }}
      {...useJobListFilterSlots(query, members, true)}
      results={{
        kind: 'ready',
        content: (
          <AuftraegeSectionTable
            section="active"
            paginationLabel="Aktuelle Aufträge"
            rawEntries={rawActive}
            query={query}
            statusFilter={activeStatusFilter}
            onResetFilters={() => {
              query.resetFilters();
              onStatusFilterChange('alle');
            }}
            {...sectionTableProps}
          />
        ),
      }}
    />
  );
}

/** The entries a section holds before its search and filters. */
function sectionCount(
  section: 'parked' | 'archived',
  rawEntries: UnifiedListEntry[],
  pagination: JobListPagination | undefined,
): number {
  return pagination?.pages[section].sectionTotal ?? rawEntries.length;
}

type AuftraegeSecondarySectionProps = {
  section: 'parked' | 'archived';
  /** The disclosure heading, also the label of the section's pagination. */
  title: string;
  rawEntries: UnifiedListEntry[];
  query: AuftraegeSectionQuery;
  members: OrgMemberOption[];
  expanded: boolean;
  onToggle: () => void;
  headingRef?: Ref<HTMLButtonElement>;
  isArchive?: boolean;
  sectionTableProps: AuftraegeSectionTableSharedProps;
};

/** The Parkplatz or Archiv section, shown only while it holds entries. */
function AuftraegeSecondarySection({
  section,
  title,
  rawEntries,
  query,
  members,
  expanded,
  onToggle,
  headingRef,
  isArchive,
  sectionTableProps,
}: AuftraegeSecondarySectionProps) {
  const count = sectionCount(section, rawEntries, sectionTableProps.pagination);
  // Hidden while empty: Parkplatz and Archiv are side lists; the main list explains an empty page.
  if (count === 0) return null;
  return (
    <AuftraegeCollapsibleSection
      title={title}
      count={count}
      expanded={expanded}
      onToggle={onToggle}
      {...(headingRef && { headingRef })}
    >
      <SecondaryJobListToolbar title={title} query={query} members={members} />
      <AuftraegeSectionTable
        section={section}
        paginationLabel={title}
        rawEntries={rawEntries}
        query={query}
        onResetFilters={query.resetFilters}
        isArchive={isArchive}
        {...sectionTableProps}
      />
    </AuftraegeCollapsibleSection>
  );
}

/** The live list, the section queries and the section disclosure state of the Aufträge page. */
function useAuftraegeContentState({
  jobs: initialJobs,
  projects: initialProjects,
  jobAssignmentMap: initialJobAssignmentMap,
  isAdminOrManager,
  pagination,
}: AuftraegeContentProps) {
  const { jobs, setJobs, setRawProjects, projects, jobAssignmentMap, setJobAssignmentMap } =
    useLiveAuftraegeData({
      initialJobs,
      initialProjects,
      initialJobAssignmentMap,
      showParkingReasons: isAdminOrManager,
    });

  const navigation = useListNavigation();
  const queries = useAuftraegeSectionQueries(pagination, navigation);
  const [activeStatusFilterState, setActiveStatusFilter] = useState<AuftraegeActiveStatusFilter>(
    pagination?.queries.active.status ?? 'alle',
  );
  const [parkplatzExpanded, setParkplatzExpanded] = useState(true);
  const parkedHeading = useRef<HTMLButtonElement>(null);
  /** Brings the heading to the top and gives it the focus, so the keyboard goes on from there. */
  function jumpToParked(): void {
    setParkplatzExpanded(true);
    parkedHeading.current?.focus({ preventScroll: true });
    parkedHeading.current?.scrollIntoView();
  }
  const [archiveExpandedState, setArchiveExpanded] = useState(pagination?.queries.archived.enabled ?? false);
  const activeStatusFilter =
    pagination && !navigation.busy ? pagination.queries.active.status : activeStatusFilterState;
  const archiveExpanded =
    pagination && !navigation.busy ? pagination.queries.archived.enabled : archiveExpandedState;
  // The create button lives in the page header outside the data boundary.
  const { open: createDialogOpen, setOpen: setCreateDialogOpen } = usePageAction();

  const list = useAuftraegeOptimisticList({
    jobs,
    projects,
    setJobs,
    setRawProjects,
    setJobAssignmentMap,
    initialJobs,
    initialProjects,
  });

  return {
    jobs,
    jobAssignmentMap,
    navigation,
    ...queries,
    activeStatusFilter,
    setActiveStatusFilter,
    parkplatzExpanded,
    setParkplatzExpanded,
    parkedHeading,
    jumpToParked,
    archiveExpanded,
    setArchiveExpanded,
    createDialogOpen,
    setCreateDialogOpen,
    list,
  };
}

/**
 * The office opens jobs from here, and their billing section waits in its own
 * chunk. The first pointer movement or focus inside the list downloads it, so
 * a job opens without waiting for it, while neither the cold start nor the
 * field worker loads it.
 */
function useBillingSectionWarmup(isAdminOrManager: boolean) {
  const warmed = useRef(false);
  if (!isAdminOrManager) return undefined;
  return () => {
    if (warmed.current) return;
    warmed.current = true;
    // eslint-disable-next-line no-restricted-syntax -- an early download that fails costs nothing yet: the section downloads again when it renders and reports the failure there
    void downloadWorkBillingPartiesSection().catch(() => undefined);
  };
}

export function AuftraegeContent(props: AuftraegeContentProps) {
  const { clientMap, members, isAdminOrManager, visibleColumns, pagination } = props;
  const state = useAuftraegeContentState(props);
  const { list, navigation, activeQuery, archivedQuery, archiveExpanded } = state;
  const { rawActive, rawParked, rawArchived } = list;
  usePageActionLoader(
    isAdminOrManager ? lazyCreateDialogs.preload : null,
    lazyCreateDialogs.useWaiting(state.createDialogOpen),
  );
  const warmBillingSection = useBillingSectionWarmup(isAdminOrManager);

  const sectionTableProps: AuftraegeSectionTableSharedProps = {
    pagination,
    navigationBusy: navigation.busy,
    initialIds: list.initialIds,
    localPendingIds: list.localPendingIds,
    clientMap,
    isAdminOrManager,
    jobAssignmentMap: state.jobAssignmentMap,
    members,
    visibleColumns,
    rowFeedback: list.rowFeedback,
    onJobUpdated: list.handleJobEdited,
    onJobDeleteRequested: list.handleJobDeleteRequested,
    onProjectUpdated: list.handleProjectEdited,
    onProjectDeleteRequested: list.handleProjectDeleteRequested,
  };

  return (
    <UsableContent name="auftraege" count={state.jobs.length}>
      <div className="space-y-6" onPointerMove={warmBillingSection} onFocus={warmBillingSection}>
        <AuftraegeActiveSection
          activeStatusFilter={state.activeStatusFilter}
          onStatusFilterChange={(status) => {
            state.setActiveStatusFilter(status);
            if (pagination) activeQuery.navigate({ status });
          }}
          rawActive={rawActive}
          query={activeQuery}
          members={members}
          parkedCount={sectionCount('parked', rawParked, pagination)}
          onJumpToParked={state.jumpToParked}
          sectionTableProps={sectionTableProps}
        />

        <AuftraegeSecondarySection
          section="parked"
          title="Parkplatz"
          headingRef={state.parkedHeading}
          rawEntries={rawParked}
          query={state.parkedQuery}
          members={members}
          expanded={state.parkplatzExpanded}
          onToggle={() => state.setParkplatzExpanded((v) => !v)}
          sectionTableProps={sectionTableProps}
        />

        <AuftraegeSecondarySection
          section="archived"
          title="Archiv"
          rawEntries={rawArchived}
          query={archivedQuery}
          members={members}
          expanded={archiveExpanded}
          onToggle={() => {
            state.setArchiveExpanded((value) => !value);
            if (pagination) archivedQuery.navigate({ open: archiveExpanded ? null : '1' });
          }}
          isArchive
          sectionTableProps={sectionTableProps}
        />

        {isAdminOrManager && (
          <lazyCreateDialogs.Dialog
            members={members}
            open={state.createDialogOpen}
            onOpenChange={state.setCreateDialogOpen}
            list={list}
          />
        )}
      </div>
    </UsableContent>
  );
}
