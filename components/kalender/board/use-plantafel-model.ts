'use client';

import { visitOverlaps } from '@/lib/calendar/visit-overlaps';
import { useMemo } from 'react';
import {
  boardDayKey,
  indexBoardDays,
  indexBoardDispatch,
  plannedMinutesByEmployeeDate,
  type CalendarBoardContext,
  type CalendarBoardDay,
} from '@/lib/calendar/board';
import { boardColumns, type BoardColumn } from '@/lib/calendar/board-layout';
import type { DispatchRecipientDerivedState } from '@/lib/dispatch/types';
import {
  actualMinutesByUserDate,
  groupBoardRows,
  matchesBoardSearch,
  occurrenceSpan,
  plannedWorkDays,
  type BoardRowModel,
  type BoardTeamGroup,
} from '@/lib/calendar/board-model';
import { boardJobsByRow, filterBoardGroups } from '@/lib/calendar/board-row-filters';
import type { CalendarPreferences } from '@/lib/calendar/preferences';
import type { CalendarJob } from '@/lib/jobs/types';
import { DEFAULT_DAILY_TARGET_MINUTES } from '@/lib/personnel/targets';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { useBoardAbsences } from '../board-absences-context';

type PlantafelModelInput = {
  revealToday?: boolean;
  anchorIso: string;
  todayIso: string;
  preferences: CalendarPreferences;
  showActualTime: boolean;
  board: CalendarBoardContext;
  jobs: CalendarJob[];
  entries: TimeEntry[];
  /** The minute tick that refreshes the actual-time totals. */
  nowTick: number;
  isManager: boolean;
  collapsedTeams: ReadonlySet<string>;
};

/** The lookups of the board context, each memoized on its own source. */
function useBoardIndexes(board: CalendarBoardContext) {
  const days = useMemo(() => indexBoardDays(board.days), [board.days]);
  const dispatch = useMemo(() => indexBoardDispatch(board.dispatch), [board.dispatch]);
  const materialDemandJobIds = useMemo(
    () => new Set(board.materialDemandJobIds),
    [board.materialDemandJobIds],
  );
  const recordIdByUserId = useMemo(
    () =>
      new Map(board.rows.flatMap((row) => (row.userId ? [[row.userId, row.employeeRecordId] as const] : []))),
    [board.rows],
  );
  return { days, dispatch, materialDemandJobIds, recordIdByUserId };
}

/** Planned minutes and work per person-day from the window's visits, and recorded minutes while the toggle is on. */
function useBoardMinutes(input: {
  jobs: CalendarJob[];
  entries: TimeEntry[];
  days: ReadonlyMap<string, CalendarBoardDay>;
  recordIdByUserId: ReadonlyMap<string, string>;
  showActualTime: boolean;
  nowTick: number;
}) {
  const { jobs, entries, days, recordIdByUserId, showActualTime, nowTick } = input;
  const planned = useMemo(
    () =>
      plannedMinutesByEmployeeDate(
        jobs,
        (record, date) => days.get(boardDayKey(record, date))?.targetMinutes ?? DEFAULT_DAILY_TARGET_MINUTES,
        recordIdByUserId,
      ),
    [days, jobs, recordIdByUserId],
  );
  const actual = useMemo(
    () => (showActualTime ? actualMinutesByUserDate(entries, new Date(nowTick)) : null),
    [entries, nowTick, showActualTime],
  );
  const workDays = useMemo(() => plannedWorkDays(jobs, recordIdByUserId), [jobs, recordIdByUserId]);
  return { planned, actual, workDays };
}

type BoardRowCardsInput = Pick<
  PlantafelModelInput,
  'preferences' | 'board' | 'jobs' | 'isManager' | 'collapsedTeams'
> & {
  columns: BoardColumn[];
  days: ReadonlyMap<string, CalendarBoardDay>;
  planned: ReadonlyMap<string, number>;
  workDays: ReadonlySet<string>;
  dispatch: ReadonlyMap<string, DispatchRecipientDerivedState>;
};

/** The search-filtered cards, the filtered team groups, the visible rows and each row's cards. */
function useBoardRowCards(input: BoardRowCardsInput) {
  const { preferences, board, jobs, isManager, collapsedTeams, columns, days, planned, workDays, dispatch } =
    input;
  const { people } = useBoardAbsences();
  const visibleJobs = useMemo(
    () => (preferences.showJobs ? jobs.filter((job) => matchesBoardSearch(job, preferences.search)) : []),
    [jobs, preferences.search, preferences.showJobs],
  );

  // „Nur Konflikte" keeps rows with an overbooked day, a challenge or a visit missing its person; a dispatch filter keeps rows with a matching card.
  const groups = useMemo<BoardTeamGroup[]>(
    () =>
      filterBoardGroups({
        groups: groupBoardRows({
          rows: board.rows,
          includeUnassigned: isManager,
          memberUserIds: preferences.memberUserIds,
          teamIds: preferences.teamIds,
        }),
        visibleJobs,
        columns,
        days,
        planned,
        workDays,
        dispatch,
        dispatchStates: preferences.dispatchStates,
        onlyConflicts: preferences.onlyConflicts,
        people,
      }),
    [
      isManager,
      people,
      board.rows,
      columns,
      days,
      dispatch,
      planned,
      workDays,
      preferences.dispatchStates,
      preferences.memberUserIds,
      preferences.onlyConflicts,
      preferences.teamIds,
      visibleJobs,
    ],
  );

  const rowModels = useMemo<BoardRowModel[]>(
    () => groups.flatMap((group) => (collapsedTeams.has(group.key) ? [] : group.rows)),
    [collapsedTeams, groups],
  );
  // The summary and the search reset cover folded teams too. Folding
  // changes only which rows the surface renders, never their assignments.
  const jobsByRow = useMemo(
    () =>
      boardJobsByRow({
        rowModels: groups.flatMap((group) => group.rows),
        visibleJobs,
        dispatch,
        dispatchStates: preferences.dispatchStates,
        people,
      }),
    [dispatch, people, preferences.dispatchStates, groups, visibleJobs],
  );
  const summary = useMemo(() => {
    const ids = new Set<string>();
    for (const jobs of jobsByRow.values())
      for (const job of jobs) {
        if (job.entryKind === 'internal' || ids.has(job.id)) continue;
        const span = occurrenceSpan(job);
        if (span && columns.some(({ date }) => span.startDate <= date && date < span.endDateExclusive))
          ids.add(job.id);
      }
    const peopleCount = groups.reduce(
      (n, group) => n + group.rows.filter((row) => row.kind === 'person').length,
      0,
    );
    return { peopleCount, visitCount: ids.size };
  }, [groups, columns, jobsByRow]);
  const searchHidesVisits =
    preferences.showJobs &&
    preferences.search.trim() !== '' &&
    [...jobsByRow.values()].every((row) => row.length === 0);
  return { groups, rowModels, jobsByRow, summary, searchHidesVisits };
}

/**
 * The Plantafel's derived data (P1-24a): columns, the day and dispatch
 * indexes, planned and actual minutes, the filtered team groups, the visible
 * rows and each row's cards. Every value is memoized on its own inputs, so a
 * row only re-renders when something it shows changes.
 */
export function usePlantafelModel(input: PlantafelModelInput) {
  const { anchorIso, todayIso, preferences, showActualTime, board, jobs, entries, nowTick, isManager } =
    input;
  const { collapsedTeams } = input;
  const columns = useMemo(
    () =>
      boardColumns({
        anchorIso,
        horizonWeeks: preferences.horizonWeeks,
        hideWeekends: preferences.hideWeekends,
        revealToday: input.revealToday ?? false,
        todayIso,
      }),
    [anchorIso, input.revealToday, preferences.hideWeekends, preferences.horizonWeeks, todayIso],
  );
  const { days, dispatch, materialDemandJobIds, recordIdByUserId } = useBoardIndexes(board);
  const { planned, actual, workDays } = useBoardMinutes({
    jobs,
    entries,
    days,
    recordIdByUserId,
    showActualTime,
    nowTick,
  });

  const { groups, rowModels, jobsByRow, summary, searchHidesVisits } = useBoardRowCards({
    preferences,
    board,
    jobs,
    isManager,
    collapsedTeams,
    columns,
    days,
    planned,
    workDays,
    dispatch,
  });

  const overlaps = useMemo(() => {
    const visible = new Map(rowModels.map(({ key }) => [key, jobsByRow.get(key) ?? []] as const));
    return visitOverlaps(visible, columns);
  }, [jobsByRow, rowModels, columns]);
  const running = useMemo(
    () => runningVisits(entries, nowTick, rowModels, jobsByRow),
    [entries, nowTick, rowModels, jobsByRow],
  );
  return {
    running,
    overlaps,
    columns,
    days,
    dispatch,
    materialDemandJobIds,
    planned,
    workDays,
    actual,
    groups,
    rowModels,
    jobsByRow,
    summary,
    /** A search is set and no visit it matches survives the filters: the board shows its reset, not only free days. */
    searchHidesVisits,
  };
}

export type PlantafelModel = ReturnType<typeof usePlantafelModel>;

// An execution state belongs to the job. Only a live work segment for this
// assignee during this visit is evidence that this particular visit is running.
function runningVisits(
  entries: TimeEntry[],
  nowTick: number,
  rowModels: BoardRowModel[],
  jobsByRow: ReadonlyMap<string, CalendarJob[]>,
) {
  const live = new Map(
    entries.flatMap((entry) =>
      entry.isRunning &&
      entry.activityKind === 'work' &&
      entry.jobId &&
      Date.parse(entry.timestamp) <= nowTick
        ? [[entry.userId, entry.jobId] as const]
        : [],
    ),
  );
  const byRow = new Map<string, string>();
  if (live.size)
    for (const model of rowModels) {
      const jobId = model.row?.userId && live.get(model.row.userId);
      if (!jobId) continue;
      const matches = jobsByRow
        .get(model.key)
        ?.filter(
          (job) =>
            job.jobId === jobId &&
            job.executionState === 'in_progress' &&
            (!job.occurrenceStatus || job.occurrenceStatus === 'scheduled') &&
            job.startAt &&
            job.endAt &&
            Date.parse(job.startAt) <= nowTick &&
            nowTick < Date.parse(job.endAt),
        );
      if (matches?.length === 1 && matches[0]) byRow.set(model.key, matches[0].id);
    }
  return byRow;
}
