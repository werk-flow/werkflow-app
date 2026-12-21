'use client';

import { memo, useMemo } from 'react';
import { cn } from '@/lib/utils';
import type { BoardColumn } from '@/lib/calendar/board-layout';
import { formatRefusalDate } from '@/lib/calendar/messages';
import { getHolidayContextDays, type OrganizationHolidayCalendar } from '@/lib/personnel/targets';
import {
  BOARD_CORNER_CLASS,
  BOARD_DAY_HEADING_CLASS,
  BOARD_HEADER_CLASS,
  BoardDayHeading,
  boardGridColumns,
} from './board-parts';

/** The holiday and closure label per date around the anchor's year, for the header row. */
export function useBoardHeaderLabels(
  anchorIso: string,
  holidays: OrganizationHolidayCalendar,
): ReadonlyMap<string, string> {
  return useMemo(() => {
    const labels = new Map<string, string>();
    const year = Number(anchorIso.slice(0, 4));
    for (const holiday of getHolidayContextDays(holidays, year - 1, year + 1))
      labels.set(holiday.date, holiday.name);
    for (const closure of holidays.closureDays)
      labels.set(closure.closureDate, closure.label ?? 'Betriebsruhe');
    return labels;
  }, [anchorIso, holidays]);
}

/** The Plantafel's sticky header row: the name column and one header per day with its holiday label. */
export const BoardHeader = memo(function BoardHeader({
  columns,
  scrollable,
  labels,
}: {
  columns: BoardColumn[];
  scrollable: boolean;
  labels: ReadonlyMap<string, string>;
}): React.JSX.Element {
  return (
    <div
      role="row"
      className={BOARD_HEADER_CLASS}
      style={{ gridTemplateColumns: boardGridColumns(columns.length, scrollable) }}
    >
      <div role="columnheader" className={BOARD_CORNER_CLASS}>
        Mitarbeiter
      </div>
      {columns.map((column) => {
        const label = labels.get(column.date);
        return (
          <div
            key={column.date}
            role="columnheader"
            data-board-column={column.date}
            className={cn(
              BOARD_DAY_HEADING_CLASS,
              (column.isWeekend || label) && 'bg-calendar-cell-off',
              column.isToday && 'border-x border-x-primary-text',
            )}
            title={label ?? undefined}
          >
            <BoardDayHeading
              weekday={column.weekday}
              number={
                <span
                  className={cn(
                    'flex size-6 items-center justify-center rounded-full text-sm tabular-nums',
                    column.isToday ? 'bg-primary-text font-semibold text-background' : 'font-medium',
                  )}
                >
                  {Number(column.date.slice(8, 10))}
                </span>
              }
            />
            {label && (
              <span
                className="max-w-full truncate text-xs text-calendar-holiday-foreground"
                aria-label={`${formatRefusalDate(column.date)}: ${label}`}
              >
                {label}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
});
