import { memo, type ComponentProps, type CSSProperties, type ReactElement, type ReactNode } from 'react';

import { CALENDAR_LAYER_CLASS } from '@/components/kalender/surface/layers';
import { WeekVisitContext } from '@/components/shared/calendar-visit';
import { useMediaQuery } from '@/hooks/use-media-query';
import { Skeleton } from '@/components/ui/skeleton';
import {
  WEEKDAY_SHORT,
  type BoardColumn,
  type BoardLaneItem,
  type BoardSpanItem,
} from '@/lib/calendar/board-layout';
import { cn, dayMonth } from '@/lib/utils';

// The calendar's week grid: people against days. The board and its loading
// view render these parts, so both have the same columns, rows and lines.

/** What a part takes besides its content: data attributes, ARIA and handlers, never its look. */
type PartProps = Omit<ComponentProps<'div'>, 'className' | 'style' | 'children'> &
  Partial<Record<`data-${string}`, string | number | undefined>>;

type GridStyle = CSSProperties &
  Record<
    | '--calendar-columns'
    | '--calendar-inset'
    | '--calendar-gap'
    | '--calendar-name-edge'
    | '--calendar-compact',
    string
  >;

const NAME_WIDTH = 184;
/** For the week's scroller: a control that focus or a script brings into view stops beside the sticky names. */
export const CALENDAR_WEEK_SCROLL_STYLE = { scrollPaddingLeft: NAME_WIDTH } as const;
/** One week fits a page of 1280 px; several weeks keep wider days and scroll sideways. */
const DAY_MIN_WIDTH = { week: 104, weeks: 140 } as const;
// Minimum occupied lane in both the skeleton and the board. Longer titles and chips can grow it.
const CARD_HEIGHT = {
  compact: 'var(--calendar-compact)',
  // Reserve one 20px dispatch pill and its gap before wrapped details grow the lane.
  comfortable: 'max(84px, var(--calendar-compact) + 21px)',
} as const;
const LINE = 1;

export type CalendarDensity = keyof typeof CARD_HEIGHT;

/**
 * The columns of every row, set once for the grid. The name column takes
 * up to 208 px after reserving 1058 px for the five weekdays in the wide layout.
 * Start's narrower pane keeps 184 px.
 */
function gridStyle(columns: readonly BoardColumn[], wide: boolean): GridStyle {
  // Until the landing week is known, reserve one undivided area next to the names.
  const tracks = Math.max(1, columns.length);
  const dayMinWidth = columns.length > 7 ? DAY_MIN_WIDTH.weeks : DAY_MIN_WIDTH.week;
  const nameWidth = columns.length > 7 ? `${NAME_WIDTH}px` : `clamp(${NAME_WIDTH}px, 100% - 1058px, 208px)`;
  return {
    minWidth: NAME_WIDTH + tracks * dayMinWidth,
    '--calendar-columns': `${nameWidth} repeat(${tracks}, minmax(${dayMinWidth}px, 1fr))`,
    '--calendar-compact': wide ? '65.5px' : '58.9px',
    '--calendar-inset': wide ? '6px' : '5px',
    '--calendar-gap': 'calc(var(--calendar-inset) - 1px)',
    // Today's frame is the edge of its own column.
    '--calendar-name-edge': columns[0]?.isToday ? 'transparent' : 'var(--calendar-grid)',
  };
}

const COLUMNS_STYLE = { gridTemplateColumns: 'var(--calendar-columns)' } as const;

/** The grid's element. Everything inside it shares one set of columns and scrolls together. */
export function CalendarGrid({
  columns,
  children,
  ...props
}: PartProps & { columns: readonly BoardColumn[]; children: ReactNode }): ReactElement {
  const wide = useMediaQuery('(min-width: 1536px)');
  return (
    <WeekVisitContext value={wide ? 'wide' : 'desktop'}>
      <div {...props} className="relative min-w-0">
        <div className="relative" style={gridStyle(columns, wide)}>
          {children}
        </div>
      </div>
    </WeekVisitContext>
  );
}

// A week opens on today, or without today on its first day. The first header
// stays mounted for the whole week, so this stable ref runs once per week and
// before paint: a filter or new data never undoes a manual scroll.
function revealWeek(firstDay: HTMLDivElement | null): void {
  const column = firstDay?.parentElement?.querySelector<HTMLElement>('[data-today]') ?? firstDay;
  const viewport = column?.closest<HTMLElement>('[data-calendar-scroll-container], [data-loading-week]');
  if (!column || !viewport) return;
  // The day timeline shares this viewport. Start from the header's own coordinates.
  viewport.scrollLeft = Math.max(0, column.offsetLeft + column.offsetWidth - viewport.clientWidth);
}

// Today's frame is one rounded box over the head and the rows. The head
// stays on top while the rows scroll, so each draws its half and cuts the
// corners off where the other goes on.
const TODAY_FRAME_CLASS = 'pointer-events-none absolute inset-x-0 rounded-md border border-primary-text';
const TODAY_FRAME_HEAD = { top: 0, bottom: -8, clipPath: 'inset(0 0 8px)' } as const;
const TODAY_FRAME_ROWS = { top: -8, bottom: 0, clipPath: 'inset(8px 0 0)' } as const;

/**
 * The sticky head: „Mitarbeiter“, then a day per column with its date, today's
 * mark and its holiday. The route reserves the header until it knows the days.
 */
export const CalendarGridHead = memo(function CalendarGridHead({
  columns,
  labels,
  loading,
}: {
  columns: readonly BoardColumn[];
  /** The holiday or closure per date. */
  labels?: ReadonlyMap<string, string>;
  loading?: 'rows';
}): ReactElement {
  return (
    <div
      role="row"
      className={cn(
        'sticky top-0 grid border-t border-calendar-grid bg-background text-xs leading-5 font-semibold text-muted-foreground',
        CALENDAR_LAYER_CLASS.sticky,
      )}
      style={COLUMNS_STYLE}
    >
      <div
        role="columnheader"
        data-board-corner=""
        className={cn(
          'sticky left-0 border-b border-calendar-grid bg-background p-2 text-center',
          CALENDAR_LAYER_CLASS.sticky,
        )}
      >
        Mitarbeiter
      </div>
      {columns.length === 0 && (
        <div className="border-b border-calendar-grid">
          <Skeleton className="m-2 h-5" />
        </div>
      )}
      {columns.map((column, index) => {
        const label = labels?.get(column.date);
        const today = column.isToday;
        return (
          <div
            key={column.date}
            ref={index === 0 && columns.length <= 7 ? revealWeek : undefined}
            role="columnheader"
            data-today={today ? '' : undefined}
            {...(loading ? {} : { 'data-board-column': column.date })}
            className={cn(
              'relative flex min-w-0 flex-col gap-1.5 border-b border-calendar-grid py-2',
              (column.isWeekend || label) && 'bg-calendar-cell-off',
              today ? 'text-foreground' : 'px-2',
            )}
            style={today ? { paddingInline: 'clamp(2px, 50% - 52px, 8px)' } : undefined}
            title={label}
          >
            <div
              className="flex items-center whitespace-nowrap"
              style={{ gap: 'clamp(2px, 100% - 99px, 6px)' }}
            >
              <span>
                {WEEKDAY_SHORT[column.weekday]} {dayMonth(column.date)}
              </span>
              {today && (
                <span className="rounded-sm bg-primary-text px-1.5 py-0.5 text-2xs text-background">
                  Heute
                </span>
              )}
            </div>
            {label && <span className="w-full truncate font-normal">{label}</span>}
            {today && <span aria-hidden="true" className={TODAY_FRAME_CLASS} style={TODAY_FRAME_HEAD} />}
          </div>
        );
      })}
    </div>
  );
});

/** The rows under the head, with today's frame over their cells and under the sticky names. */
export function CalendarGridRows({
  columns,
  children,
}: {
  columns: readonly BoardColumn[];
  children: ReactNode;
}): ReactElement {
  const today = columns.findIndex((column) => column.isToday);
  return (
    <div role="rowgroup" className="relative isolate">
      {children}
      {today >= 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1] grid"
          style={COLUMNS_STYLE}
        >
          <div className="relative" style={{ gridColumn: today + 2 }}>
            <div className={TODAY_FRAME_CLASS} style={TODAY_FRAME_ROWS} />
          </div>
        </div>
      )}
    </div>
  );
}

/** A team's line: its name over the name column, then an empty line across the days. */
export function CalendarTeamRow({ children }: { children: ReactNode }): ReactElement {
  return (
    <div role="row" className="grid" style={COLUMNS_STYLE}>
      {/* The cell carries the grid role so the toggle keeps its button semantics. */}
      <div
        role="rowheader"
        className={cn(
          'sticky left-0 flex h-7 items-stretch border-b border-calendar-grid bg-background text-xs font-semibold text-muted-foreground',
          CALENDAR_LAYER_CLASS.sticky,
        )}
      >
        {children}
      </div>
      <div className="border-b border-calendar-grid" style={{ gridColumn: '2 / -1' }} aria-hidden="true" />
    </div>
  );
}

/**
 * A person's row. Its lanes hold the cards, one under another; what the name
 * cell needs beyond them stays free below, so a card keeps its own height.
 */
export function CalendarRow({
  overlaps,
  lanes,
  density,
  children,
  ...props
}: PartProps & {
  overlaps?: boolean;
  lanes: number;
  density: CalendarDensity;
  children: ReactNode;
}): ReactElement {
  const minimum = lanes ? CARD_HEIGHT[density] : '26px';
  return (
    <div
      role="row"
      {...props}
      className="grid"
      style={{
        ...COLUMNS_STYLE,
        gridTemplateRows: `${overlaps ? 'auto' : LINE + 'px'} repeat(${Math.max(1, lanes)}, minmax(${minimum}, auto)) 1fr`,
        rowGap: 'var(--calendar-gap)',
      }}
    >
      {children}
    </div>
  );
}

/** The sticky cell that says whose row it is: the disc, the name with a line below, the planned week. */
export function CalendarNameCell({
  avatar,
  name,
  detail,
  hours,
}: {
  avatar?: ReactNode;
  name: ReactNode;
  detail?: ReactNode;
  hours?: ReactNode;
}): ReactElement {
  return (
    <div
      role="rowheader"
      className={cn(
        'sticky left-0 flex min-w-0 flex-col justify-center gap-1.5 border-b border-calendar-grid bg-background py-2 pr-2 text-xs',
        CALENDAR_LAYER_CLASS.sticky,
      )}
      style={{ gridColumn: 1, gridRow: '1 / -1', boxShadow: '1px 0 0 var(--calendar-name-edge)' }}
    >
      <div className="flex min-w-0 items-center gap-2">
        {avatar}
        <div className="flex min-w-0 flex-1 flex-col items-start">
          <div className="flex max-w-full font-semibold">{name}</div>
          {detail && <div className="max-w-full truncate text-muted-foreground">{detail}</div>}
        </div>
      </div>
      {hours}
    </div>
  );
}

/** Planned against target hours of the days shown: a bar and „31/39 Std.“, red once it is over. */
export function CalendarHoursBar({
  share,
  over,
  label,
  description,
}: {
  /** The bar's fill from 0 to 1. */
  share: number;
  over: boolean;
  label: string;
  /** The sentence behind the figures. */
  description: string;
}): ReactElement {
  return (
    <div className="flex items-center gap-2 text-2xs text-muted-foreground" title={description}>
      <div
        aria-hidden="true"
        className="h-1 flex-1 overflow-hidden rounded-xs bg-muted"
        style={{ maxWidth: 80 }}
      >
        <div
          className={cn('h-full', over ? 'bg-destructive' : 'bg-info')}
          style={{ width: `${Math.min(1, Math.max(0, share)) * 100}%` }}
        />
      </div>
      <span aria-hidden="true" className={cn('tabular-nums', over && 'font-semibold text-destructive')}>
        {label}
      </span>
      <span className="sr-only">{description}</span>
    </div>
  );
}

const CELL_TONE_CLASS = {
  open: 'bg-background',
  off: 'bg-calendar-cell-off',
  holiday: 'bg-calendar-holiday',
} as const;

/** One day of a row, behind the row's cards. `blocked` hatches a day the person is not there for. */
export function CalendarDayCell({
  index,
  tone,
  blocked = false,
  children,
  ...props
}: PartProps & {
  /** The day's place among the columns, from 0. */
  index: number;
  tone: keyof typeof CELL_TONE_CLASS;
  blocked?: boolean;
  children?: ReactNode;
}): ReactElement {
  return (
    <div
      {...props}
      className={cn(
        'focus-surface group/cell relative grid min-w-0 border-b border-l border-calendar-grid outline-none',
        CELL_TONE_CLASS[tone],
        blocked &&
          'bg-[repeating-linear-gradient(-45deg,transparent,transparent_6px,var(--calendar-grid)_6px,var(--calendar-grid)_7px)]',
      )}
      style={{ gridColumn: index + 2, gridRow: '1 / -1', gridTemplateRows: 'subgrid' }}
    >
      {children}
    </div>
  );
}

/** Where a card or bar lies: its first day, how many days it covers and its lane, each from 0. */
export type CalendarLanePlacement = Omit<BoardLaneItem<BoardSpanItem>, 'item'>;

export function CalendarLane({
  column,
  span,
  lane,
  children,
  ...props
}: PartProps & CalendarLanePlacement & { children: ReactNode }): ReactElement {
  return (
    <div
      {...props}
      className="relative min-w-0"
      style={{
        gridColumn: `${column + 2} / span ${span}`,
        gridRow: lane + 2,
        // Leave the day's left border and both insets free for the pointer.
        marginInline: 'calc(var(--calendar-inset) + 1px) var(--calendar-inset)',
      }}
    >
      {children}
    </div>
  );
}
