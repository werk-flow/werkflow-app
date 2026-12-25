'use client';

import { useState, useMemo } from 'react';

import { type Job, type ProjectWithDetails } from '@/lib/jobs/types';
import {
  buildUnifiedList,
  splitEntries,
  matchesSearch,
  sortUnifiedEntries,
  getEntryUnifiedStatus,
  EMPTY_FILTER_STATE,
  type FilterState,
  type SortColumn,
  type UnifiedListEntry,
} from '@/lib/jobs/unified-list';
import { resolveAuftraegeSortColumn, type AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import { sortByShownDate, type NextVisits } from '@/lib/jobs/shown-date';
import { applyDropdownFilters } from '@/lib/jobs/dropdown-filters';
import { useLiveAuftraegeData } from '@/hooks/use-live-auftraege-data';

export type ActiveStatusFilter = 'alle' | 'not_started' | 'in_progress' | 'interrupted';

interface EmbeddedAuftraegeEntriesInput {
  initialJobs: Job[];
  initialProjects: ProjectWithDetails[];
  clientMap: Record<string, string>;
  initialJobAssignmentMap: Record<string, string[]>;
  nextVisits: NextVisits | undefined;
  hideEmptyProjects: boolean;
  visibleColumns: AuftraegeColumnId[];
}

/** Status, search, filter and sort state of the active, Parkplatz and Archiv sections. */
export function useEmbeddedAuftraegeListState() {
  const [activeStatusFilter, setActiveStatusFilter] = useState<ActiveStatusFilter>('alle');
  const [activeSearch, setActiveSearch] = useState('');
  const [activeFilters, setActiveFilters] = useState<FilterState>(EMPTY_FILTER_STATE);
  const [activeSortCol, setActiveSortCol] = useState<SortColumn>('datum');
  // Open work starts with what comes next, the Parkplatz and the Archiv with the latest.
  const [activeSortDir, setActiveSortDir] = useState<'asc' | 'desc'>('asc');

  const [parkplatzSearch, setParkplatzSearch] = useState('');
  const [parkplatzFilters, setParkplatzFilters] = useState<FilterState>(EMPTY_FILTER_STATE);
  const [parkplatzSortCol, setParkplatzSortCol] = useState<SortColumn>('datum');
  const [parkplatzSortDir, setParkplatzSortDir] = useState<'asc' | 'desc'>('desc');

  const [archiveSearch, setArchiveSearch] = useState('');
  const [archiveFilters, setArchiveFilters] = useState<FilterState>(EMPTY_FILTER_STATE);
  const [archiveSortCol, setArchiveSortCol] = useState<SortColumn>('datum');
  const [archiveSortDir, setArchiveSortDir] = useState<'asc' | 'desc'>('desc');

  return {
    activeStatusFilter,
    setActiveStatusFilter,
    activeSearch,
    setActiveSearch,
    activeFilters,
    setActiveFilters,
    activeSortCol,
    setActiveSortCol,
    activeSortDir,
    setActiveSortDir,
    parkplatzSearch,
    setParkplatzSearch,
    parkplatzFilters,
    setParkplatzFilters,
    parkplatzSortCol,
    setParkplatzSortCol,
    parkplatzSortDir,
    setParkplatzSortDir,
    archiveSearch,
    setArchiveSearch,
    archiveFilters,
    setArchiveFilters,
    archiveSortCol,
    setArchiveSortCol,
    archiveSortDir,
    setArchiveSortDir,
  };
}

export type EmbeddedAuftraegeListState = ReturnType<typeof useEmbeddedAuftraegeListState>;

interface EmbeddedAuftraegeSectionsInput {
  rawActive: UnifiedListEntry[];
  rawParked: UnifiedListEntry[];
  rawArchived: UnifiedListEntry[];
  clientMap: Record<string, string>;
  jobAssignmentMap: Record<string, string[]>;
  nextVisits: NextVisits | undefined;
  visibleColumns: AuftraegeColumnId[];
}

/** A list of its section in the chosen order; the date is the one its rows show. */
function sortSection(
  entries: UnifiedListEntry[],
  column: SortColumn,
  direction: 'asc' | 'desc',
  { clientMap, nextVisits }: Pick<EmbeddedAuftraegeSectionsInput, 'clientMap' | 'nextVisits'>,
) {
  return column === 'datum'
    ? sortByShownDate(entries, direction, nextVisits)
    : sortUnifiedEntries(entries, column, direction, clientMap);
}

/** The active section's entries after its status, search and dropdown filters, in its sort order. */
function useEmbeddedAuftraegeFilteredActive(
  {
    activeStatusFilter,
    activeSearch,
    activeFilters,
    activeSortCol,
    activeSortDir,
  }: EmbeddedAuftraegeListState,
  {
    rawActive,
    clientMap,
    jobAssignmentMap,
    nextVisits,
    visibleColumns,
  }: Omit<EmbeddedAuftraegeSectionsInput, 'rawParked' | 'rawArchived'>,
) {
  return useMemo(() => {
    const effectiveSortColumn = resolveAuftraegeSortColumn(activeSortCol, visibleColumns);
    let result = rawActive;
    if (activeStatusFilter !== 'alle') {
      result = result.filter((e) => getEntryUnifiedStatus(e) === activeStatusFilter);
    }
    if (activeSearch) {
      result = result.filter((e) => matchesSearch(e, activeSearch, clientMap));
    }
    result = applyDropdownFilters(result, activeFilters, jobAssignmentMap);
    return sortSection(result, effectiveSortColumn, activeSortDir, { clientMap, nextVisits });
  }, [
    rawActive,
    activeStatusFilter,
    activeSearch,
    activeFilters,
    activeSortCol,
    activeSortDir,
    clientMap,
    jobAssignmentMap,
    nextVisits,
    visibleColumns,
  ]);
}

/** Each section's entries after its status, search and dropdown filters, in its sort order. */
function useEmbeddedAuftraegeFilteredSections(
  listState: EmbeddedAuftraegeListState,
  {
    rawActive,
    rawParked,
    rawArchived,
    clientMap,
    jobAssignmentMap,
    nextVisits,
    visibleColumns,
  }: EmbeddedAuftraegeSectionsInput,
) {
  const {
    parkplatzSearch,
    parkplatzFilters,
    parkplatzSortCol,
    parkplatzSortDir,
    archiveSearch,
    archiveFilters,
    archiveSortCol,
    archiveSortDir,
  } = listState;

  const filteredActive = useEmbeddedAuftraegeFilteredActive(listState, {
    rawActive,
    clientMap,
    jobAssignmentMap,
    nextVisits,
    visibleColumns,
  });

  const filteredParked = useMemo(() => {
    const effectiveSortColumn = resolveAuftraegeSortColumn(parkplatzSortCol, visibleColumns);
    let result = rawParked;
    if (parkplatzSearch) {
      result = result.filter((e) => matchesSearch(e, parkplatzSearch, clientMap));
    }
    result = applyDropdownFilters(result, parkplatzFilters, jobAssignmentMap);
    return sortSection(result, effectiveSortColumn, parkplatzSortDir, { clientMap, nextVisits });
  }, [
    rawParked,
    parkplatzSearch,
    parkplatzFilters,
    parkplatzSortCol,
    parkplatzSortDir,
    clientMap,
    jobAssignmentMap,
    nextVisits,
    visibleColumns,
  ]);

  const filteredArchived = useMemo(() => {
    const effectiveSortColumn = resolveAuftraegeSortColumn(archiveSortCol, visibleColumns);
    let result = rawArchived;
    if (archiveSearch) {
      result = result.filter((e) => matchesSearch(e, archiveSearch, clientMap));
    }
    result = applyDropdownFilters(result, archiveFilters, jobAssignmentMap);
    return sortSection(result, effectiveSortColumn, archiveSortDir, { clientMap, nextVisits });
  }, [
    rawArchived,
    archiveSearch,
    archiveFilters,
    archiveSortCol,
    archiveSortDir,
    clientMap,
    jobAssignmentMap,
    nextVisits,
    visibleColumns,
  ]);

  return { filteredActive, filteredParked, filteredArchived };
}

/** Live entries filtered and sorted per section. */
export function useEmbeddedAuftraegeEntries(
  listState: EmbeddedAuftraegeListState,
  {
    initialJobs,
    initialProjects,
    clientMap,
    initialJobAssignmentMap,
    nextVisits,
    hideEmptyProjects,
    visibleColumns,
  }: EmbeddedAuftraegeEntriesInput,
) {
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const { jobs, setJobs, setRawProjects, projects, jobAssignmentMap, setJobAssignmentMap } =
    useLiveAuftraegeData({
      initialJobs,
      initialProjects,
      initialJobAssignmentMap,
    });

  const unifiedEntries = useMemo(() => {
    const entries = buildUnifiedList(jobs, projects);
    if (!hideEmptyProjects) return entries;

    return entries.filter((entry) => entry.type !== 'project' || entry.childJobs.length > 0);
  }, [hideEmptyProjects, jobs, projects]);

  const {
    active: rawActive,
    parked: rawParked,
    archived: rawArchived,
  } = useMemo(() => splitEntries(unifiedEntries), [unifiedEntries]);

  const activeStatusCounts = useMemo(() => {
    const count = (status: ActiveStatusFilter) =>
      rawActive.filter((entry) => getEntryUnifiedStatus(entry) === status).length;
    return {
      alle: rawActive.length,
      not_started: count('not_started'),
      in_progress: count('in_progress'),
      interrupted: count('interrupted'),
    };
  }, [rawActive]);

  const { filteredActive, filteredParked, filteredArchived } = useEmbeddedAuftraegeFilteredSections(
    listState,
    {
      rawActive,
      rawParked,
      rawArchived,
      clientMap,
      jobAssignmentMap,
      nextVisits,
      visibleColumns,
    },
  );

  return {
    createDialogOpen,
    setCreateDialogOpen,
    jobs,
    setJobs,
    setRawProjects,
    jobAssignmentMap,
    setJobAssignmentMap,
    unifiedEntries,
    rawParked,
    rawArchived,
    activeStatusCounts,
    filteredActive,
    filteredParked,
    filteredArchived,
  };
}
