import type { ReactElement } from 'react';

import { PHONE_DAY_CLASS } from '@/components/kalender/board/board-parts';
import {
  DAY_AXIS_CLASS,
  DAY_CORNER_CLASS,
  DAY_HEADER_CLASS,
  DAY_ROW_HEADING_CLASS,
  DAY_ROWS_CLASS,
  DAY_TIMELINE_CLASS,
  timelineStyle,
} from '@/components/kalender/day-view/day-parts';
import {
  CalendarDayCell,
  CalendarGrid,
  CalendarGridHead,
  CalendarGridRows,
  CalendarLane,
  CalendarNameCell,
  CalendarRow,
  type CalendarDensity,
} from '@/components/shared/calendar-grid';
import { CalendarMonth, LoadingMonthWeek, useDesktopMonth } from '@/components/shared/calendar-month';
import { Skeleton } from '@/components/ui/skeleton';
import { boardColumns, DEFAULT_BOARD_DENSITY, type BoardColumn } from '@/lib/calendar/board-layout';
import { DAY_LANE_HEIGHT, DAY_NAME_COLUMN_PX, FITTED_DAY_CSS } from '@/lib/calendar/day-layout';
import { monthWeeks } from '@/lib/calendar/month-layout';
import type { CalendarNavigationView } from '@/lib/calendar/navigation';
import { cn } from '@/lib/utils';

const PEOPLE = [0, 1, 2, 3, 4] as const;

/** A week whose dates are not known yet: only its weekdays show. */
const UNDATED_WEEK = boardColumns({
  anchorIso: '2026-12-14',
  horizonWeeks: 1,
  hideWeekends: false,
  todayIso: '',
});

/** The people of a loading week: the widths of their two lines in px and their cards from Monday to Friday. */
const LOADING_ROWS = [
  { name: 92, detail: 58, cards: [2, 1, 1, 1, 0] },
  { name: 68, detail: 74, cards: [1, 1, 0, 1, 0] },
  { name: 104, detail: 48, cards: [1, 1, 1, 1, 0] },
  { name: 80, detail: 66, cards: [1, 2, 1, 0, 1] },
  { name: 98, detail: 54, cards: [1, 0, 1, 0, 0] },
  { name: 62, detail: 72, cards: [1, 1, 1, 0, 0] },
] as const;

/**
 * The calendar's view while it loads: the empty frame the view then fills. The
 * parts for a phone and for a desktop are siblings, as each view draws either;
 * the box clips the day's axis, which is wider than the page.
 */
export function KalenderContentSkeleton({
  view,
  isAdminOrManager,
  columns,
  monthAnchor,
  density = DEFAULT_BOARD_DENSITY,
}: {
  view: CalendarNavigationView;
  monthAnchor?: string | undefined;
  isAdminOrManager: boolean;
  /** The week's days; absent until the browser knows today. */
  columns?: readonly BoardColumn[] | undefined;
  /** The saved density; before it is read the default of `lib/calendar/preferences.ts`. */
  density?: CalendarDensity;
}): ReactElement {
  return (
    <div
      className="flex flex-col min-h-full overflow-hidden"
      data-loading-week={view === 'week' ? '' : undefined}
      role="status"
      aria-label="Kalender wird geladen"
    >
      {view === 'week' && (
        <WeekSkeleton
          columns={columns}
          density={density}
          people={isAdminOrManager ? LOADING_ROWS.length : 1}
        />
      )}
      {view === 'day' && <DaySkeleton rows={isAdminOrManager ? PEOPLE.length : 1} />}
      {view === 'month' && <MonthSkeleton monthAnchor={monthAnchor} />}
    </div>
  );
}

/** The week grid with its days, and in the rows only what is still unknown. */
function WeekSkeleton({
  columns,
  density,
  people,
}: {
  columns: readonly BoardColumn[] | undefined;
  density: CalendarDensity;
  people: number;
}): ReactElement {
  const days = columns ?? UNDATED_WEEK;
  return (
    <>
      <div aria-hidden="true" className="hidden sm:block">
        <CalendarGrid columns={days}>
          <CalendarGridHead columns={days} loading={columns ? 'rows' : 'dates'} />
          <CalendarGridRows columns={days}>
            {LOADING_ROWS.slice(0, people).map((row) => (
              <LoadingPerson key={row.name} row={row} columns={days} density={density} />
            ))}
          </CalendarGridRows>
        </CalendarGrid>
      </div>
      {UNDATED_WEEK.map(({ weekday }) => (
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

function LoadingPerson({
  row,
  columns,
  density,
}: {
  row: (typeof LOADING_ROWS)[number];
  columns: readonly BoardColumn[];
  density: CalendarDensity;
}): ReactElement {
  const comfortable = density === 'comfortable';
  const secondLine = (
    <Skeleton className={comfortable ? 'mt-1.5 h-3' : 'my-0.5 h-3'} style={{ width: row.detail }} />
  );
  return (
    <CalendarRow lanes={Math.max(...row.cards)} density={density}>
      <CalendarNameCell
        avatar={<Skeleton className="size-6.5 shrink-0 rounded-full" />}
        name={<Skeleton className="h-3.5" style={{ width: row.name }} />}
        // „Kompakt“ has no role line, so its second line stands for the hours.
        {...(comfortable ? { detail: secondLine } : { hours: secondLine })}
      />
      {columns.map((column, index) => (
        <CalendarDayCell key={column.date} index={index} tone={column.isWeekend ? 'off' : 'open'}>
          {comfortable && <span className="mb-0.5 h-4" style={{ gridRow: -2 }} />}
        </CalendarDayCell>
      ))}
      {columns.flatMap((column, index) =>
        Array.from({ length: row.cards[column.weekday] ?? 0 }, (_, lane) => (
          <CalendarLane key={`${column.date}:${lane}`} column={index} span={1} lane={lane}>
            <Skeleton className="h-full rounded-sm" />
          </CalendarLane>
        )),
      )}
    </CalendarRow>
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

function MonthSkeleton({ monthAnchor }: { monthAnchor: string | undefined }): ReactElement {
  // Before the selected date reaches the loading view, reserve a typical month.
  const desktop = useDesktopMonth();
  const length = monthAnchor ? monthWeeks(monthAnchor, '').length : 5;
  return (
    <div className="flex flex-1 flex-col" aria-hidden="true">
      <CalendarMonth desktop={desktop}>
        {Array.from({ length }, (_, week) => (
          <LoadingMonthWeek key={week} desktop={desktop} />
        ))}
      </CalendarMonth>
    </div>
  );
}
