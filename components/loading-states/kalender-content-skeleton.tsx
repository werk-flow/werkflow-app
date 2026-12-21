import type { ReactElement } from 'react';

import {
  BOARD_CELL_CLASS,
  BOARD_CORNER_CLASS,
  BOARD_DAY_HEADING_CLASS,
  BOARD_HEADER_CLASS,
  BOARD_ROW_HEADING_CLASS,
  BOARD_TEAM_NAME_CLASS,
  BoardDayHeading,
  boardGridColumns,
  boardGridRows,
  BoardTeamLine,
  PHONE_DAY_CLASS,
} from '@/components/kalender/board/board-parts';
import {
  DAY_AXIS_CLASS,
  DAY_CORNER_CLASS,
  DAY_HEADER_CLASS,
  DAY_ROW_HEADING_CLASS,
  DAY_ROWS_CLASS,
  DAY_TIMELINE_CLASS,
  timelineStyle,
} from '@/components/kalender/day-view/day-parts';
import { Skeleton } from '@/components/ui/skeleton';
import { DAY_LANE_HEIGHT, DAY_NAME_COLUMN_PX, FITTED_DAY_CSS } from '@/lib/calendar/day-layout';
import type { CalendarNavigationView } from '@/lib/calendar/navigation';
import { cn } from '@/lib/utils';

const WEEK = [0, 1, 2, 3, 4, 5, 6] as const;
const PEOPLE = [0, 1, 2, 3, 4] as const;

/**
 * The calendar's view while it loads: the empty frame the view then fills. The
 * parts for a phone and for a desktop are siblings, as each view draws either;
 * the box clips the day's axis, which is wider than the page.
 */
export function KalenderContentSkeleton({
  view,
  isAdminOrManager,
}: {
  view: CalendarNavigationView;
  isAdminOrManager: boolean;
}): ReactElement {
  return (
    <div
      className="flex flex-col min-h-full overflow-hidden"
      role="status"
      aria-label="Kalender wird geladen"
    >
      {view === 'week' && <WeekSkeleton />}
      {view === 'day' && <DaySkeleton rows={isAdminOrManager ? PEOPLE.length : 1} />}
      {view === 'month' && <MonthSkeleton />}
    </div>
  );
}

/** One week of the Plantafel: the line without a person, then a team with its people. */
function WeekSkeleton(): ReactElement {
  return (
    <>
      <div
        aria-hidden="true"
        className={cn(BOARD_HEADER_CLASS, 'hidden sm:grid')}
        style={{ gridTemplateColumns: boardGridColumns(WEEK.length, false) }}
      >
        <div className={BOARD_CORNER_CLASS}>Mitarbeiter</div>
        {WEEK.map((weekday) => (
          <div key={weekday} className={cn(BOARD_DAY_HEADING_CLASS, weekday >= 5 && 'bg-calendar-cell-off')}>
            <BoardDayHeading weekday={weekday} number={<Skeleton className="size-6 rounded-full" />} />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="hidden sm:block">
        <BoardRowSkeleton />
        <BoardTeamLine>
          <div className={BOARD_TEAM_NAME_CLASS}>
            <Skeleton className="h-3 w-20" />
          </div>
        </BoardTeamLine>
        {PEOPLE.map((person) => (
          <BoardRowSkeleton key={person} person />
        ))}
      </div>
      {WEEK.map((weekday) => (
        <div
          key={weekday}
          aria-hidden="true"
          className={cn(PHONE_DAY_CLASS, 'border-b last:border-b-0 sm:hidden')}
        >
          <Skeleton className="h-5 w-16" />
          {/* The compact empty state „Keine Termine.“ is one 20 px line. */}
          <Skeleton className="h-5 w-44" />
        </div>
      ))}
    </>
  );
}

function BoardRowSkeleton({ person = false }: { person?: boolean }): ReactElement {
  return (
    <div
      className="grid"
      style={{
        gridTemplateColumns: boardGridColumns(WEEK.length, false),
        gridTemplateRows: boardGridRows(1, { compact: false, person }),
      }}
    >
      <div className={BOARD_ROW_HEADING_CLASS} style={{ gridColumn: 1, gridRow: '1 / -1' }}>
        <Skeleton className="my-0.5 h-4 w-28" />
        {person && <Skeleton className="my-0.5 h-3 w-16" />}
      </div>
      {WEEK.map((weekday) => (
        <div
          key={weekday}
          className={cn(BOARD_CELL_CLASS, weekday >= 5 ? 'bg-calendar-cell-off' : 'bg-background')}
          style={{ gridColumn: weekday + 2, gridRow: '1 / -1' }}
        />
      ))}
    </div>
  );
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** The day's hour axis on desktop. On phones each list begins with a name or the employee's day label. */
function DaySkeleton({ rows }: { rows: number }): ReactElement {
  const people = Array.from({ length: rows }, (_, row) => row);
  const label = <Skeleton className="h-5 w-32" />;
  const entry = <Skeleton className="h-4 w-64 max-w-full" />;
  return (
    <>
      <div aria-hidden="true" className={cn(DAY_HEADER_CLASS, 'hidden sm:flex')} style={FITTED_DAY_CSS}>
        <div className={DAY_CORNER_CLASS} style={{ width: DAY_NAME_COLUMN_PX }}>
          Mitarbeiter
        </div>
        <div className={cn(DAY_AXIS_CLASS, 'flex flex-1')}>
          {HOURS.map((hour) => (
            <div key={hour} className="flex-1 border-l border-calendar-grid">
              <Skeleton className="mt-2 ml-1 h-3 w-8" />
            </div>
          ))}
        </div>
      </div>
      <div aria-hidden="true" className={cn(DAY_ROWS_CLASS, 'hidden sm:flex')} style={FITTED_DAY_CSS}>
        {people.map((row) => (
          <div
            key={row}
            className="flex flex-1"
            style={{ minHeight: DAY_LANE_HEIGHT, maxHeight: DAY_LANE_HEIGHT * 3 }}
          >
            <div className={DAY_ROW_HEADING_CLASS} style={{ width: DAY_NAME_COLUMN_PX }}>
              <Skeleton className="my-0.5 h-4 w-28" />
            </div>
            <div
              className={cn(DAY_TIMELINE_CLASS, 'flex-1 bg-background')}
              style={timelineStyle(undefined, 'calc(100% / 24)', 'calc(100% / 48)')}
            />
          </div>
        ))}
      </div>
      {rows === 1 ? (
        <>
          <div className="mx-4 mt-3 sm:hidden">{label}</div>
          <div className="mx-4 mt-2 py-0.5 sm:hidden">{entry}</div>
        </>
      ) : (
        <div aria-hidden="true" className="mx-4 my-3 space-y-5 sm:hidden">
          {people.map((row) => (
            <div key={row} className="space-y-2">
              {label}
              <div className="py-0.5">{entry}</div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function MonthSkeleton(): ReactElement {
  return (
    <div className="grid grid-cols-7" aria-hidden="true">
      {Array.from({ length: 42 }, (_, index) => (
        <div key={index} className="h-24 space-y-3 border-b border-r p-2">
          <Skeleton className="h-3 w-5" />
          {index % 4 === 0 && <Skeleton className="h-6 w-full" />}
        </div>
      ))}
    </div>
  );
}
