'use client';
import { WorkListFigures } from '../work-list-figures';
import { useWorkListPreview } from '../use-work-list-preview';
import { useListNavigation } from '@/hooks/use-list-navigation';
import type { JobListPagination } from '@/lib/jobs/list-page';

import { useRef, useState, type ComponentProps, type Ref } from 'react';
import { SectionTitle } from '@/components/shared/section-title';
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
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { downloadJobDetailContent } from '../job-detail/job-detail-content-download';
import type { AuftraegeActiveStatusFilter } from './auftraege-list-filters';
import {
  activeStatusCounts,
  AuftraegeCollapsibleSection,
  AuftraegeSectionTable,
  FilteredTable,
  useAuftraegeSectionEntries,
  SecondaryJobListToolbar,
  useJobListFilterSlots,
} from './auftraege-list-sections';
import { JobListSections, ActiveJobListFrame, JOB_LIST_REFRESH, ParkedJump } from './job-list-frame';
import { useAuftraegeOptimisticList } from './use-auftraege-optimistic-list';
import { useAuftraegeSections, type AuftraegeSectionQuery } from './use-auftraege-section-query';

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
  interruptedHref?: string | undefined;
}

type AuftraegeSectionTableSharedProps = Omit<
  ComponentProps<typeof AuftraegeSectionTable>['table'],
  'preview'
>;

type AuftraegeActiveSectionProps = {
  interruptedHref?: string | undefined;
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
  interruptedHref,
  activeStatusFilter,
  onStatusFilterChange,
  rawActive,
  query,
  members,
  parkedCount,
  onJumpToParked,
  sectionTableProps,
}: AuftraegeActiveSectionProps) {
  const { pagination, clientMap } = sectionTableProps;
  const counts = activeStatusCounts(rawActive, pagination);
  const table = {
    ...sectionTableProps,
    section: 'active' as const,
    rawEntries: rawActive,
    query,
    statusFilter: activeStatusFilter,
  };
  const entries = useAuftraegeSectionEntries(table);
  const preview = useWorkListPreview(
    interruptedHref ? entries : [],
    clientMap,
    JSON.stringify(pagination?.queries.active) ?? '',
  );
  const slots = useJobListFilterSlots(query, members, true);
  return (
    <ActiveJobListFrame
      figures={
        interruptedHref ? (
          <WorkListFigures
            total={counts.alle}
            running={counts.in_progress}
            interrupted={counts.interrupted}
            interruptedHref={interruptedHref}
          />
        ) : undefined
      }
      detail={preview.detail}
      titleId="auftraege-active-title"
      title={
        <SectionTitle as="h2" id="auftraege-active-title" className="text-foreground">
          Aktuelle Aufträge und Projekte
        </SectionTitle>
      }
      refresh={<RefreshButton label={JOB_LIST_REFRESH} />}
      counts={counts}
      tabs={{ value: activeStatusFilter, onChange: onStatusFilterChange }}
      jump={<ParkedJump count={parkedCount} onJump={onJumpToParked} />}
      search={{ value: query.search, onChange: query.changeSearch }}
      phoneFilter={slots.phoneFilter}
      filters={slots.filters}
      chips={slots.chips}
      results={{
        kind: 'ready',
        content: (
          <FilteredTable
            table={table}
            entries={entries}
            preview={preview}
            paginationLabel="Aktuelle Aufträge"
            onResetFilters={() => {
              query.resetFilters();
              onStatusFilterChange('alle');
            }}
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
      headingRef={headingRef}
    >
      <SecondaryJobListToolbar title={title} query={query} members={members} />
      <AuftraegeSectionTable
        section={section}
        paginationLabel={title}
        rawEntries={rawEntries}
        query={query}
        onResetFilters={query.resetFilters}
        isArchive={isArchive}
        table={sectionTableProps}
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
  const sections = useAuftraegeSections(pagination, navigation);
  const [parkplatzExpanded, setParkplatzExpanded] = useState(true);
  const parkedHeading = useRef<HTMLButtonElement>(null);
  /** Brings the heading to the top and gives it the focus, so the keyboard goes on from there. */
  function jumpToParked(): void {
    setParkplatzExpanded(true);
    parkedHeading.current?.focus({ preventScroll: true });
    parkedHeading.current?.scrollIntoView();
  }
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
    ...sections,
    parkplatzExpanded,
    setParkplatzExpanded,
    parkedHeading,
    jumpToParked,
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
  const { list, navigation, activeQuery, archivedQuery } = state;
  const { rawActive, rawParked, rawArchived } = list;
  usePageActionLoader(
    isAdminOrManager ? lazyCreateDialogs.preload : null,
    lazyCreateDialogs.useWaiting(state.createDialogOpen),
  );
  const warmBillingSection = useBillingSectionWarmup(isAdminOrManager);
  // Only over the lists: the create dialog's pointer events bubble through this tree as well.
  const jobPageIntent = isAdminOrManager ? rowIntentPrefetch(downloadJobDetailContent) : undefined;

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
      <JobListSections onIntent={warmBillingSection}>
        <div className="space-y-6" {...jobPageIntent}>
          <AuftraegeActiveSection
            interruptedHref={props.interruptedHref}
            activeStatusFilter={state.activeStatus}
            onStatusFilterChange={state.changeActiveStatus}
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
            expanded={state.archiveOpen}
            onToggle={state.toggleArchive}
            isArchive
            sectionTableProps={sectionTableProps}
          />
        </div>

        {isAdminOrManager && (
          <lazyCreateDialogs.Dialog
            members={members}
            open={state.createDialogOpen}
            onOpenChange={state.setCreateDialogOpen}
            list={list}
          />
        )}
      </JobListSections>
    </UsableContent>
  );
}
