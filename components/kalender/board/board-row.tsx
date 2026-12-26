'use client';

import { PlainButton } from '@/components/ui/plain-button';
import { InitialsStack } from '@/components/ui/avatar';
import {
  CalendarHoursBar,
  CalendarLane,
  CalendarNameCell,
  CalendarRow,
} from '@/components/shared/calendar-grid';
import { memo, useMemo } from 'react';
import {
  boardCellCapacity,
  boardDayKey,
  describePlannedHours,
  dispatchStateFor,
  isStartedOccurrence,
  plannedHoursTotal,
  showsDayHours,
  type CalendarBoardDay,
  type CalendarBoardRow,
} from '@/lib/calendar/board';
import {
  packLanes,
  type BoardColumn,
  type BoardLaneItem,
  type BoardSpanItem,
} from '@/lib/calendar/board-layout';
import {
  absenceItems,
  occurrenceSpan,
  type BoardAbsenceItem,
  type BoardRowModel,
  type SchoolCalendarEntry,
} from '@/lib/calendar/board-model';
import { BOARD_ROW_CONTENT_CHECKS } from '@/lib/calendar/board-row-memo';
import type { CalendarJob } from '@/lib/jobs/types';
import type { SicknessCalendarEntry } from '@/lib/sickness/actions';
import type { VacationCalendarEntry } from '@/lib/vacation/calendar-actions';
import type { DispatchRecipientDerivedState } from '@/lib/dispatch/types';
import { getNameInitials } from '@/lib/members/profile-name';
import { unavailabilityOn } from '@/lib/planning/availability';
import { getRoleLabel } from '@/lib/roles';
import { memoPropsEqual } from '@/lib/ui/memo-equality';
import { BarSegment } from '../surface/bar-segment';
import type { DragSession } from '../drag-engine/drag-engine';
import { BoardCell } from './board-cell';
import { BoardRowCard } from './board-row-card';
import type { CalendarSurfaceActions } from './types';

type LaneEntry = BoardSpanItem &
  (
    | { kind: 'job'; job: CalendarJob }
    | { kind: 'absence'; label: string; pending: boolean; absenceKind: BoardAbsenceItem['kind'] }
  );

export type BoardRowProps = {
  model: BoardRowModel;
  rowIndex: number;
  columns: BoardColumn[];
  jobs: CalendarJob[];
  vacation: readonly VacationCalendarEntry[];
  sickness: readonly SicknessCalendarEntry[];
  school: readonly SchoolCalendarEntry[];
  days: ReadonlyMap<string, CalendarBoardDay>;
  planned: ReadonlyMap<string, number>;
  /** The person-days scheduled work covers, from every visit, filtered or not. */
  workDays: ReadonlySet<string>;
  actual: ReadonlyMap<string, { minutes: number; pending: boolean }> | null;
  dispatch: ReadonlyMap<string, DispatchRecipientDerivedState>;
  materialDemandJobIds: ReadonlySet<string>;
  compact: boolean;
  /** The wall clock for the started-occurrence lock; a minute tick from the board. */
  nowMs: number;
  actions: CalendarSurfaceActions;
  startDrag: (event: React.PointerEvent, session: DragSession) => void;
  hoveredOccurrenceId: string | null;
  onHoverLink: (occurrenceId: string | null) => void;
  isolate: (employeeRecordId: string) => void;
};

/** The row's visits and, for a person, the absences, packed into lanes. */
function boardRowLanes(
  {
    jobs,
    vacation,
    sickness,
    school,
    columns,
  }: Pick<BoardRowProps, 'jobs' | 'vacation' | 'sickness' | 'school' | 'columns'>,
  row: CalendarBoardRow | null,
) {
  const items: LaneEntry[] = [];
  for (const job of jobs) {
    const span = occurrenceSpan(job);
    if (span) items.push({ ...span, kind: 'job', job });
  }
  if (row) {
    for (const absence of absenceItems({
      vacation,
      sickness,
      school,
      employeeRecordId: row.employeeRecordId,
    })) {
      items.push({
        ...absence,
        kind: 'absence',
        label: absence.label,
        pending: absence.pending,
        absenceKind: absence.kind,
      });
    }
  }
  return packLanes(items, columns);
}

/** Planned against target hours of the days shown, under the name. */
function plannedWeek({ columns, days, planned }: BoardRowProps, row: CalendarBoardRow) {
  const total = plannedHoursTotal(
    row.employeeRecordId,
    columns.map((column) => column.date),
    days,
    planned,
  );
  if (!total) return null;
  const share = total.targetMinutes > 0 ? total.plannedMinutes / total.targetMinutes : 0;
  return (
    <CalendarHoursBar
      share={total.overbooked ? 1 : share}
      over={total.overbooked}
      {...describePlannedHours(total)}
    />
  );
}

/** The sticky name cell: the office isolates the person's row by its name, the role sits below it. */
function boardRowHeader(props: BoardRowProps, row: CalendarBoardRow | null): React.JSX.Element {
  if (!row) return <CalendarNameCell name={<span className="truncate">Ohne Zuweisung</span>} />;
  const { compact, actions, isolate } = props;
  return (
    <CalendarNameCell
      avatar={
        <span aria-hidden="true" className="flex">
          <InitialsStack people={[{ name: row.displayName, initials: getNameInitials(row.displayName) }]} />
        </span>
      }
      name={
        actions.isManager ? (
          <PlainButton
            type="button"
            className="min-w-0 truncate text-left hover:underline focus-control rounded-sm"
            title="Nur diese Zeile anzeigen"
            onClick={() => isolate(row.employeeRecordId)}
          >
            {row.displayName}
          </PlainButton>
        ) : (
          <span className="truncate">{row.displayName}</span>
        )
      }
      detail={!compact && (row.role ? getRoleLabel(row.role) : 'Ohne App-Zugang')}
      hours={plannedWeek(props, row)}
    />
  );
}

function recordedOn({ actual }: BoardRowProps, row: CalendarBoardRow | null, date: string) {
  return row?.userId && actual ? actual.get(`${row.userId}:${date}`) : undefined;
}

/** „Komfortabel“ keeps the line on every person's row; „Kompakt“ opens it for an overbooked day or recorded time. */
function showsHoursLine(props: BoardRowProps, row: CalendarBoardRow): boolean {
  const { columns, days, planned, workDays, compact } = props;
  if (!compact) return true;
  return columns.some(({ date, isWeekend }) => {
    if ((recordedOn(props, row, date)?.minutes ?? 0) > 0) return true;
    const key = boardDayKey(row.employeeRecordId, date);
    const day = days.get(key);
    const { state } = boardCellCapacity({
      day,
      plannedMinutes: planned.get(key) ?? 0,
      hasPlannedWork: workDays.has(key),
      unavailability: unavailabilityOn(row, date),
      isWeekend,
    });
    return showsDayHours(day, state, compact);
  });
}

/** One day column of the row, with the day's capacity, planned and actual minutes. */
function boardRowCell(
  props: BoardRowProps,
  row: CalendarBoardRow | null,
  column: BoardColumn,
  columnIndex: number,
): React.JSX.Element {
  const { rowIndex, days, planned, workDays, compact, actions } = props;
  const key = row ? boardDayKey(row.employeeRecordId, column.date) : '';
  return (
    <BoardCell
      key={column.date}
      column={column}
      columnIndex={columnIndex}
      rowIndex={rowIndex}
      row={row}
      day={row ? days.get(key) : undefined}
      plannedMinutes={row ? (planned.get(key) ?? 0) : 0}
      actual={recordedOn(props, row, column.date)}
      compact={compact}
      actions={actions}
      hasPlannedWork={row ? workDays.has(key) : false}
      unavailability={row ? unavailabilityOn(row, column.date) : null}
    />
  );
}

/** One lane item of the row: an absence bar or a visit's card. */
function boardRowLane(
  props: BoardRowProps,
  row: CalendarBoardRow | null,
  { item, ...placement }: BoardLaneItem<LaneEntry>,
): React.JSX.Element {
  const { dispatch, materialDemandJobIds, compact, nowMs, actions, startDrag } = props;
  const { hoveredOccurrenceId, onHoverLink } = props;
  if (item.kind === 'absence') {
    // Positioned like a card: the day cells are `relative`, so a static bar would paint beneath them.
    return (
      <CalendarLane key={item.key} {...placement}>
        <BarSegment
          tone={item.pending ? 'absence-pending' : 'absence'}
          edge="single"
          label={item.label}
          startDate={item.startDate}
          className="h-full min-h-5"
        />
      </CalendarLane>
    );
  }
  return (
    <BoardRowCard
      key={item.key}
      job={item.job}
      startDate={item.startDate}
      {...placement}
      row={row}
      dispatchState={dispatchStateFor(dispatch, item.job.occurrenceId, row?.employeeRecordId ?? null)}
      materialDemand={materialDemandJobIds.has(item.job.jobId ?? '')}
      compact={compact}
      locked={isStartedOccurrence(item.job, nowMs)}
      actions={actions}
      startDrag={startDrag}
      hovered={hoveredOccurrenceId !== null && hoveredOccurrenceId === item.job.occurrenceId}
      onHoverLink={onHoverLink}
    />
  );
}

/**
 * One person (or the „Ohne Zuweisung" row) as one CSS grid: the name cell
 * sticky on the left, one background cell per column, and every card or bar
 * placed by the lane packer with a column span, so the row grows with its
 * content and a multi-day occurrence is one element.
 */
export const BoardRow = memo(function BoardRow(props: BoardRowProps) {
  const { model, columns, jobs, vacation, sickness, school, compact } = props;
  const row = model.kind === 'person' ? model.row : null;

  const { lanes, laneCount } = useMemo(
    () => boardRowLanes({ jobs, vacation, sickness, school, columns }, row),
    [columns, jobs, row, school, sickness, vacation],
  );

  const rowLabel = row ? row.displayName : 'Ohne Zuweisung';
  return (
    <CalendarRow
      data-board-row={model.key}
      aria-label={rowLabel}
      lanes={laneCount}
      density={compact ? 'compact' : 'comfortable'}
      hoursLine={row !== null && showsHoursLine(props, row)}
    >
      {boardRowHeader(props, row)}
      {columns.map((column, columnIndex) => boardRowCell(props, row, column, columnIndex))}
      {lanes.map((lane) => boardRowLane(props, row, lane))}
    </CalendarRow>
  );
}, memoPropsEqual<BoardRowProps>(BOARD_ROW_CONTENT_CHECKS));
