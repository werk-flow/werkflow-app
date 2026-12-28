'use client';

import { useMemo, useRef, useState } from 'react';
import { cn, toLocalDateString } from '@/lib/utils';
import { CalendarMonth, useDesktopMonth } from '@/components/shared/calendar-month';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useBoardHeaderLabels } from '../board/board-header';
import { canManageBlock } from '@/lib/calendar/day-row-status';
import type { OrgRole } from '@/lib/roles';
import { monthCellItemsByDate, type MonthCellItem } from '@/lib/calendar/month-cell-items';
import { monthGridRange, monthWeeks } from '@/lib/calendar/month-layout';
import type { CalendarJob } from '@/lib/jobs/types';
import type { JobParkingContext } from '@/lib/parking/types';
import type { OrganizationHolidayCalendar } from '@/lib/personnel/targets';
import type { CalendarBoardRow } from '@/lib/calendar/board';
import { groupBoardRows, type SchoolCalendarEntry } from '@/lib/calendar/board-model';
import { boardJobsByRow } from '@/lib/calendar/board-row-filters';
import { visitOverlaps } from '@/lib/calendar/visit-overlaps';
import { useBoardAbsences } from '../board-absences-context';
import type { SicknessCalendarEntry } from '@/lib/sickness/actions';
import { calculateCalendarWorkBlocks } from '@/lib/time-tracking/calendar-blocks';
import type { OrganizationTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { InteractiveCalendarSession, TimeEntry } from '@/lib/time-tracking/types';
import type { VacationCalendarEntry } from '@/lib/vacation/calendar-actions';
import { memberDisplayName, type CalendarMember } from '../members';
import type { CalendarSurfaceActions } from '../board/types';
import { useCalendarDrag, useDragSurface } from '../drag-engine/drag-engine';
import type { CalendarMutations } from '../mutations/use-calendar-mutations';
import { CALENDAR_LAYER_CLASS } from '../surface/layers';
import { useClock, useNowTick } from '../surface/use-now-tick';
import { MonthCellEntry } from './month-cell-entry';
import { monthBars, MonthWeek } from './month-week';
import { useMonthKeyboard } from './use-month-keyboard';
import { useMonthSurface } from './use-month-surface';

export type MonthViewProps = {
  date: Date;
  todayIso: string;
  jobs: CalendarJob[];
  boardRows: readonly CalendarBoardRow[];
  memberUserIds: readonly string[] | null;
  entries: TimeEntry[];
  members: CalendarMember[];
  vacation: VacationCalendarEntry[];
  sickness: SicknessCalendarEntry[];
  school: SchoolCalendarEntry[];
  holidays: OrganizationHolidayCalendar;
  organizationSettings: OrganizationTimeTrackingSettings;
  currentUserId: string;
  currentUserRole: OrgRole;
  isAdminOrManager: boolean;
  mutations: CalendarMutations;
  actions: CalendarSurfaceActions;
  parkingContexts: ReadonlyMap<string, JobParkingContext> | null;
  onParkedContextMissing: () => void;
  onOpenDay: (date: Date) => void;
  onSessionClick: (session: InteractiveCalendarSession) => void;
  verticalScroller: () => HTMLElement | null;
};

function workBlocksByUser(entries: TimeEntry[]) {
  const byUser = new Map<string, TimeEntry[]>();
  for (const entry of entries) {
    const list = byUser.get(entry.userId) ?? [];
    list.push(entry);
    byUser.set(entry.userId, list);
  }
  return new Map(
    [...byUser].map(([userId, userEntries]) => [userId, calculateCalendarWorkBlocks(userEntries)]),
  );
}

/** The month's clock, grid, items and drag surface, in the order the view renders them. */
function useMonthViewState(props: MonthViewProps) {
  const { date, todayIso, jobs, entries, members, holidays, mutations, actions } = props;
  const { parkingContexts, onParkedContextMissing, onOpenDay, verticalScroller } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const { startDrag } = useCalendarDrag();
  const [openMore, setOpenMore] = useState<string | null>(null);
  const nowTick = useNowTick();
  const clock = useClock();
  const anchorIso = toLocalDateString(date);
  const weeks = useMemo(() => monthWeeks(anchorIso, todayIso), [anchorIso, todayIso]);
  const range = useMemo(() => monthGridRange(weeks), [weeks]);

  const labels = useBoardHeaderLabels(anchorIso, holidays);
  const { people } = useBoardAbsences();
  const { boardRows, memberUserIds } = props;
  // Month has one card per visit, including when several people share it.
  const conflicts = useMemo(() => {
    const groups = groupBoardRows({ rows: boardRows, includeUnassigned: false, memberUserIds, teamIds: [] });
    const byRow = boardJobsByRow({
      rowModels: groups.flatMap((group) => group.rows),
      visibleJobs: jobs,
      people,
      dispatch: new Map(),
      dispatchStates: [],
    });
    const { rows } = visitOverlaps(byRow, weeks.flat());
    return new Set([...rows.values()].flatMap(({ visits }) => [...visits.keys()]));
  }, [boardRows, memberUserIds, jobs, people, weeks]);

  const nameByUser = useMemo(
    () => new Map(members.map((member) => [member.user_id, memberDisplayName(member)])),
    [members],
  );
  const blocksByUser = useMemo(() => workBlocksByUser(entries), [entries]);
  const { itemsByDate, blocksByUserDate } = useMemo(
    () =>
      monthCellItemsByDate({
        jobs,
        blocksByUser,
        nameByUser,
        nowTick,
        range: { from: range.from, to: range.to },
      }),
    [blocksByUser, jobs, nameByUser, nowTick, range.from, range.to],
  );

  const surface = useMonthSurface({
    rootRef,
    highlightRef,
    verticalScroller,
    mutations,
    parkingContexts,
    onParkedContextMissing,
    onPark: actions.onPark,
    blocksByUserDate,
    closedPeriods: actions.closedPeriods,
    nowMs: clock,
  });
  const touch = useMediaQuery('(any-pointer: coarse), (hover: none)');
  const desktop = useDesktopMonth();
  useDragSurface(desktop ? surface : null);
  const keyboard = useMonthKeyboard({ weeks, rootRef, onOpenDay });

  const roleByUser = useMemo(
    () => new Map(members.map((member) => [member.user_id, member.role])),
    [members],
  );
  return {
    rootRef,
    highlightRef,
    startDrag,
    desktop,
    touch,
    openMore,
    setOpenMore,
    nowTick,
    anchorIso,
    labels,
    itemsByDate,
    conflicts,
    keyboard,
    roleByUser,
  };
}

/** Each day opens the day view. Desktop also offers the entries and drag surface in place. */
export function MonthView(props: MonthViewProps): React.JSX.Element {
  const { jobs, vacation, sickness, school, organizationSettings, currentUserId, currentUserRole } = props;
  const { isAdminOrManager, actions, onOpenDay, onSessionClick } = props;
  const state = useMonthViewState(props);
  const { rootRef, highlightRef, startDrag, openMore, setOpenMore, nowTick } = state;
  const { desktop, anchorIso, labels, itemsByDate, keyboard, roleByUser } = state;

  const bars = useMemo(
    () => monthBars({ vacation, sickness, school, jobs }),
    [vacation, sickness, school, jobs],
  );
  const itemFor = (item: MonthCellItem, full: boolean, lane?: number): React.JSX.Element => (
    <MonthCellEntry
      key={item.key}
      item={item}
      conflict={item.kind === 'job' && state.conflicts.has(item.job.id)}
      full={full}
      lane={lane}
      draggable={isAdminOrManager}
      canManage={
        item.kind === 'block' &&
        canManageBlock(item.block, roleByUser.get(item.block.userId), {
          ...actions,
          currentUserRole,
          currentUserId,
        })
      }
      isAdminOrManager={isAdminOrManager}
      nowTick={nowTick}
      organizationSettings={organizationSettings}
      actions={actions}
      startDrag={startDrag}
      onSessionClick={onSessionClick}
    />
  );

  return (
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- APG grid with a roving tab stop: the day cells take tabIndex (use-month-keyboard.ts), the grid itself is no tab stop
    <div
      ref={rootRef}
      role="grid"
      aria-label="Monatskalender"
      data-month-view={anchorIso.slice(0, 7)}
      className="relative flex min-h-full min-w-0 flex-col"
      onFocus={keyboard.onFocus}
      onKeyDown={keyboard.onKeyDown}
    >
      <CalendarMonth desktop={desktop}>
        {keyboard.weeks.map((week) => (
          <MonthWeek
            key={week[0]?.date}
            week={week}
            nowTick={nowTick}
            labels={labels}
            desktop={desktop}
            touch={state.touch}
            bars={bars}
            conflicts={state.conflicts}
            itemsByDate={itemsByDate}
            itemFor={itemFor}
            openMore={openMore}
            onOpenMore={setOpenMore}
            onOpenDay={onOpenDay}
            canAdd={isAdminOrManager}
            onAdd={(dateIso) => actions.onAddEntry({ date: dateIso })}
            onOpenCard={actions.onOpenCard}
          />
        ))}
      </CalendarMonth>
      <div
        ref={highlightRef}
        hidden
        aria-hidden="true"
        data-month-highlight=""
        data-state="valid"
        className={cn(
          'pointer-events-none absolute left-0 top-0 rounded-sm ring-2 ring-inset will-change-transform data-[state=valid]:bg-calendar-drop-valid data-[state=valid]:ring-success data-[state=refused]:bg-calendar-drop-refused data-[state=refused]:ring-destructive',
          CALENDAR_LAYER_CLASS.overlay,
        )}
      />
    </div>
  );
}
