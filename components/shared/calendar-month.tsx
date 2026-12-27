import type { ReactElement, ReactNode } from 'react';
import { CALENDAR_LAYER_CLASS } from '@/components/kalender/surface/layers';
import { Skeleton } from '@/components/ui/skeleton';
import { useMediaQuery } from '@/hooks/use-media-query';
import { WEEKDAY_SHORT } from '@/lib/calendar/board-layout';
import { MONTH_MAX_VISIBLE_ITEMS } from '@/lib/calendar/month-layout';
import { cn } from '@/lib/utils';

type MonthGridProps = { desktop: boolean; children: ReactNode };

export function useDesktopMonth(): boolean {
  return useMediaQuery('(min-width: 48rem)');
}

// With the parking panel beside the grid, scroll inside the calendar before a title disappears.
function monthColumns(desktop: boolean) {
  return { gridTemplateColumns: desktop ? 'repeat(7, minmax(100px, 1fr))' : 'repeat(7, minmax(46px, 1fr))' };
}

/** The weekday line and equal weeks fill the calendar's scroller, even in a short month. */
export function CalendarMonth({ desktop, children }: MonthGridProps): ReactElement {
  return (
    <>
      <div
        role="row"
        style={monthColumns(desktop)}
        className={cn(
          'sticky top-0 grid w-fit min-w-full border-y border-calendar-grid bg-background text-xs leading-5 font-semibold text-muted-foreground',
          CALENDAR_LAYER_CLASS.sticky,
        )}
      >
        {WEEKDAY_SHORT.map((weekday, index) => (
          <div
            key={weekday}
            role="columnheader"
            className={cn('p-2', !desktop && 'text-center', index >= 5 && 'bg-calendar-cell-off')}
          >
            {weekday}
          </div>
        ))}
      </div>
      <div role="rowgroup" className="grid flex-1 auto-rows-fr">
        {children}
      </div>
    </>
  );
}

/** Desktop reserves a date line, three card lanes and the overflow action. A phone has one tap target. */
export function CalendarMonthWeek({ desktop, children }: MonthGridProps): ReactElement {
  return (
    <div
      role="row"
      className="grid border-b border-calendar-grid"
      style={{
        ...monthColumns(desktop),
        gridTemplateRows: desktop
          ? `36px repeat(${MONTH_MAX_VISIBLE_ITEMS}, 28px) minmax(28px, 1fr)`
          : 'minmax(76px, 1fr)',
      }}
    >
      {children}
    </div>
  );
}

/** One background per date. A bar can cross several of them on the week's tracks. */
export function monthCellProps(index: number, today: boolean, holiday: boolean) {
  return {
    className: cn(
      'group/cell focus-surface relative grid min-w-0 border-calendar-grid',
      index > 0 && 'border-l',
      index >= 5 && 'bg-calendar-cell-off',
      holiday && 'bg-calendar-holiday',
      today && 'rounded-md border border-primary-text',
    ),
    style: { gridColumn: index + 1, gridRow: '1 / -1', gridTemplateRows: 'subgrid' },
  };
}

export function LoadingMonthWeek({ desktop }: { desktop: boolean }): ReactElement {
  return (
    <CalendarMonthWeek desktop={desktop}>
      {WEEKDAY_SHORT.map((day, index) => (
        <div key={day} role="gridcell" {...monthCellProps(index, false, false)}>
          <Skeleton className={cn('m-2 h-4 w-5', !desktop && 'mx-auto')} />
          {desktop && index % 3 === 0 && <Skeleton className="mx-1 h-6 rounded-sm" />}
        </div>
      ))}
    </CalendarMonthWeek>
  );
}
