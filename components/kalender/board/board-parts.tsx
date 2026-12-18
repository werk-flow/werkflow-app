import type { ReactElement, ReactNode } from 'react';
import { Filter, Rows3 } from 'lucide-react';

import { WEEKDAY_SHORT } from '@/lib/calendar/board-layout';
import { cn } from '@/lib/utils';

import { CALENDAR_LAYER_CLASS } from '../surface/layers';
import { BOARD_COLUMN_MIN_PX, BOARD_LANE_HEIGHT, BOARD_NAME_COLUMN_PX } from './types';

// The boxes of the Plantafel. The board and its loading screen render the same
// ones, so a box that changes changes both.

/** The name column, then one column per day. */
export function boardGridColumns(days: number, scrollable: boolean): string {
  return `${BOARD_NAME_COLUMN_PX}px repeat(${days}, minmax(${scrollable ? BOARD_COLUMN_MIN_PX : 0}px, 1fr))`;
}

/** A row's lanes; a person's row ends with the line that holds the day's hours. */
export function boardGridRows(
  lanes: number,
  { compact, person }: { compact: boolean; person: boolean },
): string {
  const laneHeight = compact ? BOARD_LANE_HEIGHT.compact : BOARD_LANE_HEIGHT.comfortable;
  return `repeat(${Math.max(1, lanes)}, minmax(${laneHeight}px, auto))${person ? ' 20px' : ''}`;
}

export const BOARD_HEADER_CLASS = cn('sticky top-0 grid bg-background', CALENDAR_LAYER_CLASS.sticky);

export const BOARD_CORNER_CLASS = cn(
  'sticky left-0 flex items-end border-b border-r border-calendar-grid bg-background px-3 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground',
  CALENDAR_LAYER_CLASS.sticky,
);

export const BOARD_DAY_HEADING_CLASS =
  'relative flex min-w-0 flex-col items-center justify-end gap-0.5 border-b border-r border-calendar-grid px-1 pb-1 pt-1.5';

/** A day's name and, below it, its number in the round mark of today. */
export function BoardDayHeading({ weekday, number }: { weekday: number; number: ReactNode }): ReactElement {
  return (
    <>
      <span className="text-xs uppercase text-muted-foreground">{WEEKDAY_SHORT[weekday]}</span>
      {number}
    </>
  );
}

export const BOARD_ROW_HEADING_CLASS = cn(
  'sticky left-0 flex min-w-0 flex-col justify-center border-b border-r border-calendar-grid bg-background px-3 py-1',
  CALENDAR_LAYER_CLASS.sticky,
);

export const BOARD_CELL_CLASS = 'relative min-w-0 border-b border-r border-calendar-grid';

/** A team's line: its name over the name column, then an empty line across the days. */
export function BoardTeamLine({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      role="row"
      className={cn('grid', className)}
      style={{ gridTemplateColumns: `${BOARD_NAME_COLUMN_PX}px 1fr` }}
    >
      {/* The cell carries the grid role so the toggle keeps its button semantics. */}
      <div role="rowheader" className={cn('sticky left-0', CALENDAR_LAYER_CLASS.sticky)}>
        {children}
      </div>
      <div className="border-b border-calendar-grid bg-background" aria-hidden="true" />
    </div>
  );
}

export const BOARD_TEAM_NAME_CLASS =
  'flex h-7 w-full items-center gap-1 border-b border-r border-calendar-grid bg-background px-2';

/** One day of the phone's list: its heading, then what it holds. */
export const PHONE_DAY_CLASS = 'space-y-1.5 px-4 py-2';

/** The board's own controls, under the views. */
export const BOARD_TOOLBAR_CLASS = 'flex flex-wrap items-center gap-2';
export const BOARD_HORIZON_CLASS = 'h-9 w-[7.5rem]';
export const BOARD_SEARCH_CLASS = 'w-40 sm:w-52';

export const BOARD_FILTER_LABEL = (
  <>
    <Filter className="size-4" aria-hidden="true" />
    <span className="sr-only sm:not-sr-only">Filter</span>
  </>
);

export function BoardDensityLabel({ compact }: { compact: boolean }): ReactElement {
  return (
    <>
      <Rows3 className="size-4" aria-hidden="true" />
      <span className="hidden lg:inline">{compact ? 'Kompakt' : 'Komfortabel'}</span>
    </>
  );
}
