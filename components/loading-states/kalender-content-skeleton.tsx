import type { ReactElement } from 'react';

import { PHONE_DAY_CLASS } from '@/components/kalender/board/board-parts';
import {
  TimelineHeader,
  DAY_ROWS_CLASS,
  DAY_TIMELINE_CLASS,
  timelineNameProps,
  timelineRowProps,
  timelineStyle,
} from '@/components/shared/calendar-timeline';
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
import { VisitLegend, loadingVisit } from '@/components/shared/calendar-visit';
import { CalendarMonth, LoadingMonthWeek, useDesktopMonth } from '@/components/shared/calendar-month';
import { Skeleton } from '@/components/ui/skeleton';
import { boardColumns, DEFAULT_BOARD_DENSITY, type BoardColumn } from '@/lib/calendar/board-layout';
import { FITTED_DAY_CSS } from '@/lib/calendar/day-layout';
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
        <VisitLegend />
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
            {loadingVisit()}
          </CalendarLane>
        )),
      )}
    </CalendarRow>
  );
}

function DaySkeleton({ rows }: { rows: number }): ReactElement {
  const people = PEOPLE.slice(0, rows);
  const label = <Skeleton className="h-5 w-32" />;
  const entry = <Skeleton className="h-11 w-full rounded-sm" />;
  return (
    <>
      <div aria-hidden="true" className="hidden flex-1 flex-col sm:flex" style={FITTED_DAY_CSS}>
        <TimelineHeader />
        <div role="rowgroup" className={DAY_ROWS_CLASS}>
          {people.map((row) => (
            <div key={row} role="row" {...timelineRowProps(1, 0)}>
              <div role="rowheader" {...timelineNameProps}>
                <div className="flex items-center gap-2">
                  <Skeleton className="size-6.5 shrink-0 rounded-full" />
                  <Skeleton className="h-3.5 w-20" />
                </div>
              </div>
              <div className={DAY_TIMELINE_CLASS} style={timelineStyle()} />
            </div>
          ))}
        </div>
      </div>
      {rows === 1 ? (
        <>
          <div className="mx-4 mt-3 sm:hidden">{label}</div>
          <div className="mx-4 mt-2 sm:hidden">{entry}</div>
        </>
      ) : (
        <div aria-hidden="true" className="divide-y px-4 sm:hidden">
          {people.map((row) => (
            <div key={row} className="space-y-2 py-3">
              {label}
              {entry}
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
