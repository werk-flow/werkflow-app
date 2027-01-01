import { Clock } from 'lucide-react';
import type { ComponentProps, ReactElement, ReactNode, Ref } from 'react';
import { BarSegment } from '@/components/kalender/surface/bar-segment';
import { CalendarCard, type CalendarCardProps } from '@/components/kalender/surface/calendar-card';
import { CALENDAR_LAYER_CLASS } from '@/components/kalender/surface/layers';
import { Button } from '@/components/ui/button';
import { figureClass } from '@/components/ui/figure';
import { PlainButton } from '@/components/ui/plain-button';
import type { PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { useMediaQuery } from '@/hooks/use-media-query';
import { WEEKDAY_SHORT } from '@/lib/calendar/board-layout';
import { formatRefusalDate } from '@/lib/calendar/messages';
import { MONTH_MAX_VISIBLE_ITEMS, type MonthCell } from '@/lib/calendar/month-layout';
import { cn } from '@/lib/utils';

type MonthGridProps = { desktop: boolean; children: ReactNode };

export function useDesktopMonth(): boolean {
  return useMediaQuery('(min-width: 48rem)');
}

// With the parking panel beside the grid, scroll inside the calendar before a title disappears.
function monthColumns(desktop: boolean) {
  return { gridTemplateColumns: desktop ? 'repeat(7, minmax(100px, 1fr))' : 'repeat(7, minmax(45px, 1fr))' };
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

/** A field worker's touch target needs more than the lane (`--calendar-track` in app/globals.css). */
const LANE = 'var(--calendar-track, 28px)';

/** Desktop reserves a date line, three card lanes and the overflow action. A phone has one tap target. */
export function CalendarMonthWeek({ desktop, children }: MonthGridProps): ReactElement {
  return (
    <div
      role="row"
      className="grid border-b border-calendar-grid"
      style={{
        ...monthColumns(desktop),
        gridTemplateRows: desktop
          ? `var(--calendar-track, 36px) repeat(${MONTH_MAX_VISIBLE_ITEMS}, ${LANE}) minmax(${LANE}, 1fr)`
          : 'minmax(76px, 1fr)',
      }}
    >
      {children}
    </div>
  );
}

/** One background per date. A bar can cross several of them on the week's tracks. */
function monthCellProps(index: number, desktop: boolean, today: boolean, holiday: boolean) {
  return {
    className: cn(
      'group/cell focus-surface relative grid min-w-0 border-calendar-grid',
      index > 0 && !today && 'border-l',
      index >= 5 && 'bg-calendar-cell-off',
      holiday && 'bg-calendar-holiday',
      today && 'rounded-md',
      today && desktop && 'border border-primary-text',
    ),
    style: { gridColumn: index + 1, gridRow: '1 / -1', gridTemplateRows: 'subgrid' },
  };
}

export function LoadingMonthWeek({ desktop }: { desktop: boolean }): ReactElement {
  return (
    <CalendarMonthWeek desktop={desktop}>
      {WEEKDAY_SHORT.map((day, index) => (
        <div key={day} role="gridcell" {...monthCellProps(index, desktop, false, false)}>
          <Skeleton className={cn('m-2 h-4 w-5', !desktop && 'mx-auto')} />
          {desktop && index % 3 === 0 && <Skeleton className="mx-1 h-6 rounded-sm" />}
        </div>
      ))}
    </CalendarMonthWeek>
  );
}

/** Keep the drag highlight in the same coordinate system as the keyboard grid. */
export function CalendarMonthGrid({
  gridRef,
  highlightRef,
  month,
  desktop,
  onFocus,
  onKeyDown,
  children,
}: MonthGridProps &
  Pick<ComponentProps<'div'>, 'onFocus' | 'onKeyDown'> & {
    gridRef: Ref<HTMLDivElement>;
    highlightRef: Ref<HTMLDivElement>;
    month: string;
  }) {
  return (
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- APG grid with a roving tab stop: the day cells take tabIndex (use-month-keyboard.ts), the grid itself is no tab stop
    <div
      ref={gridRef}
      role="grid"
      aria-label="Monatskalender"
      data-month-view={month}
      className="relative flex min-h-full min-w-0 flex-col"
      onFocus={onFocus}
      onKeyDown={onKeyDown}
    >
      <CalendarMonth desktop={desktop}>{children}</CalendarMonth>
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

/** A span uses the week's tracks, so its first lane starts after the date line. */
export function CalendarMonthSpan({
  column,
  span,
  lane,
  children,
}: {
  column: number;
  span: number;
  lane: number;
  children: ReactNode;
}) {
  return (
    <div
      role="gridcell"
      aria-colspan={span}
      className="relative min-w-0 px-1.5"
      style={{ gridColumn: `${column + 1} / span ${span}`, gridRow: lane + 2 }}
    >
      {children}
    </div>
  );
}

export function CalendarMonthAbsence({
  pending,
  label,
  startDate,
}: {
  pending: boolean;
  label: string;
  startDate: string;
}) {
  return (
    <BarSegment
      tone={pending ? 'absence-pending' : 'absence'}
      edge="single"
      label={label}
      startDate={startDate}
      className="h-6"
    />
  );
}

type MonthLine = { full: boolean; lane?: number | undefined };

function lineStyle(lane: number | undefined) {
  return { gridRow: lane === undefined ? undefined : lane + 1 };
}

/** A visit keeps the same width in a lane or the full list. Only single-day visits grow in the list. */
export function CalendarMonthVisit({
  full,
  lane,
  spanning,
  ...card
}: MonthLine & {
  spanning?: boolean;
} & Pick<CalendarCardProps, 'job' | 'conflict' | 'locked' | 'onOpen' | 'draggable' | 'onPointerDown'>) {
  return (
    <CalendarCard
      {...card}
      size="month"
      compact={!full}
      style={lineStyle(lane)}
      className={cn('w-full', full && !spanning && 'h-7')}
    />
  );
}

export function CalendarMonthWorkBlock({
  full,
  lane,
  blockId,
  focusKey,
  pending,
  movable,
  what,
  time,
  workTime,
  onClick,
  onPointerDown,
}: MonthLine &
  Pick<ComponentProps<'button'>, 'onClick' | 'onPointerDown'> & {
    blockId: string;
    focusKey: string;
    pending: boolean;
    movable: boolean;
    what: string;
    time: string;
    workTime: string;
  }) {
  const label = `${what} ${time}`;
  return (
    <PlainButton
      type="button"
      focusAppearance="surface"
      style={lineStyle(lane)}
      data-time-block={blockId}
      data-focus-key={focusKey}
      className={cn(
        'flex h-6 w-full min-w-0 items-center gap-1 rounded-sm border px-1.5 text-left text-xs',
        pending
          ? 'border-warning-line bg-warning-soft text-warning-soft-foreground'
          : 'border-calendar-actual-border bg-calendar-actual text-calendar-actual-foreground',
        movable && 'cursor-grab active:cursor-grabbing',
      )}
      title={`${label}, ${workTime}`}
      aria-label={`${label}, ${workTime}`}
      onClick={onClick}
      onPointerDown={onPointerDown}
    >
      <Clock className="size-3 shrink-0 opacity-70" aria-hidden="true" />
      <span
        className={cn('flex min-w-0 flex-1 items-center gap-1', !full && 'h-4 flex-wrap overflow-hidden')}
      >
        <span className="min-w-5 flex-1 truncate">{what}</span>{' '}
        <span className={figureClass('entry', cn('shrink-0 whitespace-nowrap', !full && 'hidden xl:block'))}>
          {time}
        </span>
        <span className={figureClass('entry', cn('truncate', !full && 'hidden 2xl:block'))}>
          {' '}
          · {workTime}
        </span>
      </span>
    </PlainButton>
  );
}

const MARKS = {
  note: 'border border-dashed border-calendar-note-border',
  visit: 'bg-calendar-planning-strong',
  pendingWork: 'bg-warning-mid',
  work: 'bg-calendar-actual-border',
  pendingAbsence: 'border border-dashed border-calendar-absence-pending-border',
  absence: 'bg-muted-foreground',
};

export function CalendarMonthMark({ tone }: { tone: keyof typeof MARKS }) {
  return <span aria-hidden="true" className={cn('h-1 w-5 rounded-full', MARKS[tone])} />;
}

type MonthDateProps = {
  cell: MonthCell;
  desktop: boolean;
  touch: boolean;
  label: string | undefined;
  children: ReactNode;
  onOpen: () => void;
  onPlan: (() => void) | undefined;
};

/** The number owns the marks on a phone. Desktop has room for a label and a separate action. */
function monthDateHeader({ cell, desktop, touch, label, children, onOpen, onPlan }: MonthDateProps) {
  const date = formatRefusalDate(cell.date);
  const number = (
    <PlainButton
      tabIndex={-1}
      data-month-day-number={cell.date}
      // The 45px phone track already reserves a 44px target and a divider. A rem minimum can exceed it.
      style={desktop ? undefined : { minWidth: 0 }}
      className={cn(
        'flex shrink-0 items-center rounded-sm text-sm tabular-nums hover:bg-hover-ghost',
        desktop ? 'group/day size-6' : 'w-full flex-col gap-0.5 pt-1',
        cell.inMonth && 'font-semibold',
        (cell.isPast || !cell.inMonth) && 'text-muted-foreground',
        cell.isToday && !desktop && 'rounded-md border border-primary-text text-primary-text',
      )}
      aria-label={`${date} in der Tagesansicht öffnen${!desktop && label ? `, ${label}` : ''}`}
      onClick={onOpen}
    >
      {/* Today's fill stays this small when a field worker's touch target grows around it. It covers
          the button, so it clears while the button is pressed and the button's own press shows. */}
      <span
        className={cn(
          desktop && 'flex size-6 shrink-0 items-center justify-center rounded-sm',
          desktop &&
            cell.isToday &&
            'bg-primary-text text-background group-[:is(:active,[data-pressed])]/day:bg-transparent group-[:is(:active,[data-pressed])]/day:text-inherit',
          !desktop && label && 'underline',
        )}
      >
        {Number(cell.date.slice(8))}
      </span>
      {!desktop && children}
    </PlainButton>
  );
  if (!desktop) return number;
  return (
    <div className="flex min-w-0 items-center gap-1 px-1.5">
      {number}
      {label && (
        <span
          data-calendar-holiday=""
          className="pointer-events-none truncate text-xs text-calendar-holiday-foreground"
        >
          {label}
        </span>
      )}
      {onPlan && (
        <PlainButton
          data-interaction-owner="components/kalender/month-view/month-day-cell.tsx#plan-entry"
          className={cn(
            'ml-auto size-6 shrink-0 rounded-md text-muted-foreground hover:bg-hover-ghost hover:text-foreground focus-visible:opacity-100 group-hover/cell:opacity-100',
            !touch && 'opacity-0',
          )}
          aria-label={`Termin am ${date} planen`}
          onClick={onPlan}
        >
          +
        </PlainButton>
      )}
    </div>
  );
}

export function CalendarMonthDate(
  props: MonthDateProps & {
    index: number;
    tabStop: boolean;
    count: number;
  },
) {
  const { cell, index, label, count, tabStop, desktop, onOpen, children } = props;
  return (
    <div
      role="gridcell"
      data-month-cell={cell.date}
      data-in-month={cell.inMonth ? 'true' : 'false'}
      aria-current={cell.isToday ? 'date' : undefined}
      aria-label={`${formatRefusalDate(cell.date)}${label ? `, ${label}` : ''}${count ? `, ${count} ${count === 1 ? 'Eintrag' : 'Einträge'}` : ''}`}
      title={label}
      {...monthCellProps(index, desktop, cell.isToday, !!label)}
      tabIndex={tabStop ? 0 : -1}
      onDoubleClick={(event) => {
        if (desktop && event.target instanceof Element && !event.target.closest('button')) onOpen();
      }}
    >
      {monthDateHeader(props)}
      {desktop && (
        <div
          data-month-day={cell.date}
          className="grid min-w-0 px-1.5"
          style={{ gridRow: '2 / -1', gridTemplateRows: 'subgrid', gridTemplateColumns: 'minmax(0, 1fr)' }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

/** The ready view supplies the popover parts so loading the grid never loads the popover. */
export function CalendarMonthOverflow({
  Trigger,
  Content,
  date,
  hidden,
  children,
}: {
  Trigger: typeof PopoverTrigger;
  Content: typeof PopoverContent;
  date: string;
  hidden: number;
  children: ReactNode;
}) {
  return (
    <>
      <Trigger asChild>
        <Button
          variant="ghost"
          size="inline"
          className="justify-start text-muted-foreground"
          style={{ gridRow: -2 }}
        >
          +{hidden} mehr
        </Button>
      </Trigger>
      <Content align="start" className="space-y-1 p-2" data-month-day-popover={date}>
        <p className="px-1 pb-1 text-sm font-medium">{formatRefusalDate(date)}</p>
        {children}
      </Content>
    </>
  );
}
