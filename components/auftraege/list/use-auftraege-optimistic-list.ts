'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import type { useLiveAuftraegeData } from '@/hooks/use-live-auftraege-data';
import { useOptimisticList, type InsertPlacement } from '@/hooks/use-optimistic-list';
import { type Job, type ProjectWithDetails } from '@/lib/jobs/types';
import { countedEntries, currentSectionCounts, type JobListPagination } from '@/lib/jobs/list-page';
import { buildUnifiedList, splitEntries, type UnifiedListEntry } from '@/lib/jobs/unified-list';
import type { AuftraegeRowFeedback } from './unified-auftraege-entry-list';
import { useAuftraegeCreateActions } from './use-auftraege-create-actions';
import { useAuftraegeLocalUpdates } from './use-auftraege-local-updates';
import { useAuftraegeRowActions } from './use-auftraege-row-actions';

const getEntityId = (entity: { id: string }): string => entity.id;

/**
 * The list sorts jobs and projects together by a column the user picks
 * (`sortUnifiedEntries`); its sort places the pending rows.
 */
const JOB_PLACEMENT: InsertPlacement<Job> = { strategy: 'surface-sort' };
const PROJECT_PLACEMENT: InsertPlacement<ProjectWithDetails> = { strategy: 'surface-sort' };

type AuftraegeOptimisticListOptions = Pick<
  ReturnType<typeof useLiveAuftraegeData>,
  'jobs' | 'projects' | 'setJobs' | 'setRawProjects' | 'setJobAssignmentMap' | 'refreshList'
> & {
  initialJobs: Job[];
  initialProjects: ProjectWithDetails[];
  pagination: JobListPagination | undefined;
};

type AuftraegeListSectionsInput = Pick<
  AuftraegeOptimisticListOptions,
  'initialJobs' | 'initialProjects' | 'pagination'
> & {
  jobOverlay: ReturnType<typeof useOptimisticList<Job>>['items'];
  projectOverlay: ReturnType<typeof useOptimisticList<ProjectWithDetails>>['items'];
  settlingIds: AuftraegeRowFeedback['settlingIds'];
  createReads: CreateReads;
};

/** The server read each own create was made on, by the create's id. */
type CreateReads = ReadonlyMap<string, JobListPagination | undefined>;

/** Only on the read a create was made on is it certain that the server's counts lack it (`countedEntries`). */
function useCreateReads(pagination: JobListPagination | undefined) {
  const currentRead = useRef(pagination);
  useEffect(() => {
    currentRead.current = pagination;
  });
  const [createReads, setCreateReads] = useState<CreateReads>(new Map());
  const noteCreate = useCallback((tempId: string) => {
    const read = currentRead.current;
    setCreateReads((prev) => new Map(prev).set(tempId, read));
  }, []);
  const noteConfirmed = useCallback((tempId: string, id: string) => {
    setCreateReads((prev) => new Map(prev).set(id, prev.get(tempId)));
  }, []);
  return { createReads, noteCreate, noteConfirmed };
}

/** The sections with their counts, row feedback and picker jobs derived from the merged optimistic view. */
function useAuftraegeListSections({
  jobOverlay,
  projectOverlay,
  settlingIds,
  createReads,
  initialJobs,
  initialProjects,
  pagination,
}: AuftraegeListSectionsInput) {
  const visibleJobs = useMemo(() => jobOverlay.map((entry) => entry.item), [jobOverlay]);
  const visibleProjects = useMemo(() => projectOverlay.map((entry) => entry.item), [projectOverlay]);
  // Creation pickers must follow the same client-owned collection as the
  // table, otherwise a confirmed create remains unselectable until the next
  // route refresh. Pending inserts stay out because their temporary ids are
  // not valid server references.
  const dialogJobs = useMemo(
    () => jobOverlay.filter((entry) => entry.tempId === null).map((entry) => entry.item),
    [jobOverlay],
  );
  const rowFeedback = useMemo<AuftraegeRowFeedback>(
    () => ({
      pendingIds: new Set(
        [...jobOverlay, ...projectOverlay]
          .filter((entry) => entry.isOptimistic)
          .map((entry) => entry.item.id),
      ),
      settlingIds,
    }),
    [jobOverlay, projectOverlay, settlingIds],
  );

  const unifiedEntries = useMemo(
    () => buildUnifiedList(visibleJobs, visibleProjects),
    [visibleJobs, visibleProjects],
  );

  const {
    active: rawActive,
    parked: rawParked,
    archived: rawArchived,
  } = useMemo(() => splitEntries(unifiedEntries), [unifiedEntries]);
  const [counted, served] = useMemo(() => {
    const servedEntries = buildUnifiedList(initialJobs, initialProjects);
    const count = (entries: UnifiedListEntry[]) =>
      splitEntries(
        pagination
          ? countedEntries(entries, servedEntries, (id) => createReads.get(id) === pagination)
          : entries,
      );
    return [count(unifiedEntries), count(servedEntries)];
  }, [unifiedEntries, initialJobs, initialProjects, pagination, createReads]);
  const counts = {
    active: currentSectionCounts(counted.active, served.active, pagination?.pages.active.statusCounts),
    parked: currentSectionCounts(counted.parked, served.parked, pagination?.pages.parked.statusCounts).alle,
    archived: currentSectionCounts(counted.archived, served.archived, pagination?.pages.archived.statusCounts)
      .alle,
  };

  const initialIds = useMemo(
    () => new Set([...initialJobs, ...initialProjects].map((entry) => entry.id)),
    [initialJobs, initialProjects],
  );
  const localPendingIds = useMemo(
    () => new Set([...rowFeedback.pendingIds, ...settlingIds]),
    [rowFeedback.pendingIds, settlingIds],
  );

  return { dialogJobs, rowFeedback, rawActive, rawParked, rawArchived, counts, initialIds, localPendingIds };
}

/**
 * The list's own-action layer: the optimistic overlay over the live jobs and
 * projects, the create, edit and delete handlers that drive it, and the
 * sections derived from the merged view.
 */
export function useAuftraegeOptimisticList({
  jobs,
  projects,
  setJobs,
  setRawProjects,
  setJobAssignmentMap,
  refreshList,
  initialJobs,
  initialProjects,
  pagination,
}: AuftraegeOptimisticListOptions) {
  // Own-action feedback (feedback canon): a create shows a pending row until
  // the server confirms, a delete removes the row before the server answers,
  // and an edited row stays marked until the refreshed props land.
  const { showBanner } = useBanner();
  const {
    items: jobOverlay,
    insert: insertJob,
    remove: removeJob,
    revert: revertJob,
    discard: discardJob,
  } = useOptimisticList({ items: jobs, getId: getEntityId, placement: JOB_PLACEMENT });
  const {
    items: projectOverlay,
    insert: insertProject,
    remove: removeProject,
    revert: revertProject,
    discard: discardProject,
  } = useOptimisticList({
    items: projects,
    getId: getEntityId,
    placement: PROJECT_PLACEMENT,
  });
  const localUpdates = useAuftraegeLocalUpdates({ setJobs, setRawProjects, setJobAssignmentMap });
  const { settlingIds, ...rowActions } = useAuftraegeRowActions({
    initialJobs,
    initialProjects,
    setJobs,
    refreshList,
    showBanner,
    removeJob,
    revertJob,
    removeProject,
    revertProject,
    handleJobUpsert: localUpdates.handleJobUpsert,
    handleJobDelete: localUpdates.handleJobDelete,
    handleProjectUpsert: localUpdates.handleProjectUpsert,
    handleProjectDelete: localUpdates.handleProjectDelete,
    handleJobAssignmentsReplace: localUpdates.handleJobAssignmentsReplace,
  });
  const { createReads, noteCreate, noteConfirmed } = useCreateReads(pagination);
  const createActions = useAuftraegeCreateActions({
    showBanner,
    noteCreate,
    noteConfirmed,
    insertJob,
    revertJob,
    discardJob,
    insertProject,
    revertProject,
    discardProject,
    handleJobCreated: localUpdates.handleJobCreated,
    handleProjectCreated: localUpdates.handleProjectCreated,
  });

  const sections = useAuftraegeListSections({
    jobOverlay,
    projectOverlay,
    settlingIds,
    createReads,
    initialJobs,
    initialProjects,
    pagination,
  });

  return {
    ...sections,
    ...rowActions,
    ...createActions,
  };
}
