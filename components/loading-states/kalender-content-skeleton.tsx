import type { ReactElement } from 'react';

import { loadingPhoneWeek } from '@/components/kalender/board/phone-week-parts';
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
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { DEFAULT_BOARD_DENSITY, type BoardColumn } from '@/lib/calendar/board-layout';
import { FITTED_DAY_CSS } from '@/lib/calendar/day-layout';
import { monthWeeks } from '@/lib/calendar/month-layout';
import type { CalendarNavigationView } from '@/lib/calendar/navigation';

const PEOPLE = [0, 1, 2, 3, 4] as const;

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
  selectedDate,
  monthAnchor,
  dayLabel,
  density = DEFAULT_BOARD_DENSITY,
}: {
  view: CalendarNavigationView;
  selectedDate?: string | undefined;
  monthAnchor?: string | undefined;
  /** The line above an employee's own day, where it is known. Its length decides how many lines it takes. */
  dayLabel?: string | undefined;
  isAdminOrManager: boolean;
  /** The week's days, once the saved preferences and anchor are known. */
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
          selectedDate={selectedDate}
          columns={columns}
          density={density}
          people={isAdminOrManager ? LOADING_ROWS.length : 1}
        />
      )}
      {view === 'day' && <DaySkeleton rows={isAdminOrManager ? PEOPLE.length : 1} ownLabel={dayLabel} />}
      {view === 'month' && <MonthSkeleton monthAnchor={monthAnchor} />}
    </div>
  );
}

/** The week grid with its days, and in the rows only what is still unknown. */
function WeekSkeleton({
  selectedDate,
  columns = [],
  density,
  people,
}: {
  columns: readonly BoardColumn[] | undefined;
  density: CalendarDensity;
  people: number;
  selectedDate: string | undefined;
}): ReactElement {
  return (
    <>
      <div aria-hidden="true" className="contents max-sm:hidden">
        <VisitLegend />
        <CalendarGrid columns={columns}>
          <CalendarGridHead columns={columns} loading="rows" />
          <CalendarGridRows columns={columns}>
            {LOADING_ROWS.slice(0, people).map((row) => (
              <LoadingPerson key={row.name} row={row} columns={columns} density={density} />
            ))}
          </CalendarGridRows>
        </CalendarGrid>
      </div>
      {loadingPhoneWeek(columns, people, selectedDate)}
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
      {columns.length === 0 && <CalendarDayCell index={0} tone="open" />}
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

function DaySkeleton({ rows, ownLabel }: { rows: number; ownLabel: string | undefined }): ReactElement {
  const people = PEOPLE.slice(0, rows);
  const label = <Skeleton className="h-5 w-32" />;
  const entry = <Skeleton className="h-11 w-full rounded-sm" />;
  return (
    <>
      <div aria-hidden="true" className="hidden flex-1 flex-col sm:flex" style={FITTED_DAY_CSS}>
        <TimelineHeader />
        <div role="rowgroup" className={DAY_ROWS_CLASS}>
          {people.map((row) => (
            <div key={row} role="row" {...timelineRowProps(1, false)}>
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
          <div className="mx-4 mt-3 text-sm text-muted-foreground sm:hidden">{ownLabel ?? label}</div>
          <div className="mx-4 mt-2 sm:hidden">
            <ListRow variant="record" skeleton className="py-0">
              {loadingVisit()}
            </ListRow>
          </div>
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
