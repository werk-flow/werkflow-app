'use client';

import { Marker } from '@/components/ui/marker';
import { PlainButton } from '@/components/ui/plain-button';
import { memo } from 'react';
import { CalendarPlus } from 'lucide-react';
import { CalendarDayCell } from '@/components/shared/calendar-grid';
import { cn } from '@/lib/utils';
import {
  boardCellCapacity,
  formatShortHours,
  showsDayHours,
  type CalendarBoardDay,
  type CalendarBoardRow,
  type CapacityState,
} from '@/lib/calendar/board';
import { statusMarkColor } from '@/components/auftraege/status-classes';
import type { Unavailability } from '@/lib/planning/availability';
import type { BoardColumn } from '@/lib/calendar/board-layout';
import { WEEKDAY_SHORT } from '@/lib/calendar/board-layout';
import { formatRefusalDate } from '@/lib/calendar/messages';
import type { CalendarSurfaceActions } from './types';

type BoardCellProps = {
  column: BoardColumn;
  ranges: string[] | undefined;
  columnIndex: number;
  rowIndex: number;
  row: CalendarBoardRow | null;
  day: CalendarBoardDay | undefined;
  plannedMinutes: number;
  actual: { minutes: number; pending: boolean } | undefined;
  compact: boolean;
  actions: CalendarSurfaceActions;
  /** One of the row's visits covers this day. */
  hasPlannedWork: boolean;
  /** Why the person cannot be planned on this day; null when they can (and on the „Ohne Zuweisung" row). */
  unavailability: Unavailability | null;
};

/** Planned against target hours in the cell's corner; compact says only the planned ones. */
function capacityCorner(
  state: CapacityState,
  plannedMinutes: number,
  targetMinutes: number,
  compact: boolean,
): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'ml-auto mb-0.5 rounded-sm px-1 text-xs tabular-nums leading-4',
        statusMarkColor('capacity', state),
      )}
    >
      {formatShortHours(plannedMinutes)}
      {compact ? '' : ` / ${formatShortHours(targetMinutes)}`}
    </span>
  );
}

/**
 * One person-day (P1-24a, criterion 6): the background tells the day's
 * nature (weekend, holiday, closure, absence, today), the corner tells the
 * capacity, the strip at the bottom tells recorded time when the toggle is
 * on, and one quiet button opens the create dialog for this person and day.
 */
export const BoardCell = memo(function BoardCell({
  column,
  ranges,
  columnIndex,
  rowIndex,
  row,
  day,
  plannedMinutes,
  actual,
  compact,
  actions,
  hasPlannedWork,
  unavailability,
}: BoardCellProps) {
  const { state, off, description } = boardCellCapacity({
    day,
    plannedMinutes,
    hasPlannedWork,
    unavailability,
    isWeekend: column.isWeekend,
  });
  const dateLabel = `${WEEKDAY_SHORT[column.weekday]} ${formatRefusalDate(column.date)}`;
  const warning = ranges && `Überschneidung ${ranges.join(', ')}`;
  const canAdd = actions.isManager && !unavailability;
  return (
    <CalendarDayCell
      index={columnIndex}
      tone={day?.reason === 'holiday' || day?.reason === 'closure' ? 'holiday' : off ? 'off' : 'open'}
      blocked={unavailability !== null}
      role="gridcell"
      tabIndex={rowIndex === 0 && columnIndex === 0 ? 0 : -1}
      data-board-cell=""
      data-row-index={rowIndex}
      data-column-index={columnIndex}
      data-date={column.date}
      data-capacity={row ? state : undefined}
      aria-label={`${row ? `${row.displayName}, ` : ''}${dateLabel}${warning ? ', ' + warning : ''}${description ? `: ${description}` : ''}`}
      title={description || undefined}
    >
      {ranges && overlapNotice(ranges)}
      <div
        className="pointer-events-none flex min-w-0 flex-wrap items-end gap-x-1 self-end px-1"
        style={{ gridRow: -2 }}
      >
        {actual && actual.minutes > 0 && (
          <span
            aria-hidden="true"
            className={cn(
              'mb-0.5 rounded-sm px-1 text-xs tabular-nums leading-4',
              actual.pending
                ? 'bg-calendar-actual-pending text-calendar-actual-pending-foreground'
                : 'bg-calendar-actual text-calendar-actual-foreground',
            )}
            title={actual.pending ? 'Ist-Zeit, Korrektur ausstehend' : 'Ist-Zeit'}
          >
            Ist {formatShortHours(actual.minutes)}
          </span>
        )}
        {row &&
          day &&
          showsDayHours(day, state, compact) &&
          capacityCorner(state, plannedMinutes, day.targetMinutes, compact)}
      </div>
      {canAdd && (
        <PlainButton
          type="button"
          // Touch has no hover: a free day shows its button, a planned one leaves the corner to the card.
          className={cn(
            'absolute right-0.5 top-0.5 z-[1] rounded-md p-1 text-muted-foreground transition-opacity hover:bg-hover-ghost hover:text-foreground focus-visible:opacity-100 focus-control group-hover/cell:opacity-100',
            hasPlannedWork ? 'opacity-0' : 'sm:[@media(hover:hover)_and_(pointer:fine)]:opacity-0',
          )}
          aria-label={`Eintrag am ${dateLabel}${row ? ` für ${row.displayName}` : ''} anlegen`}
          onClick={() => actions.onAddEntry({ date: column.date, userId: row?.userId ?? undefined })}
        >
          <CalendarPlus className="size-3.5" aria-hidden="true" />
        </PlainButton>
      )}
    </CalendarDayCell>
  );
});

function overlapNotice(ranges: readonly string[]) {
  return (
    <div className="pointer-events-none min-w-0 px-1 pt-1 text-xs font-medium" style={{ gridRow: 1 }}>
      <Marker name="conflict" secondary wrap>
        Über&shy;schnei&shy;dung
      </Marker>{' '}
      {ranges.map((range, index) => (
        <span key={index} className="inline-block whitespace-nowrap">
          {range}
          {index < ranges.length - 1 ? ', ' : ''}
        </span>
      ))}
    </div>
  );
}
