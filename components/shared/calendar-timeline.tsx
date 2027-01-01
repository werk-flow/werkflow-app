import { memo, type CSSProperties } from 'react';
import { CALENDAR_LAYER_CLASS } from '@/components/kalender/surface/layers';
import { figureClass } from '@/components/ui/figure';
import {
  DAY_LANE_HEIGHT,
  DAY_MIN_ITEM_WIDTH,
  DAY_NAME_COLUMN_PX,
  type TimedItem,
} from '@/lib/calendar/day-layout';
import { cn } from '@/lib/utils';

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const AXIS_HEIGHT = 38;
const NAME_WIDTH = { width: DAY_NAME_COLUMN_PX };

/** The loading view fits the same hours in CSS until the scroller has a measured width. */
export const TimelineHeader = memo(function TimelineHeader({
  hourWidth,
  label,
}: {
  hourWidth?: number;
  label?: string | null;
}) {
  const subdivisions = hourWidth && hourWidth >= 220 ? 4 : hourWidth && hourWidth >= 120 ? 2 : 1;
  return (
    <div
      role="row"
      className={cn(
        'sticky top-0 flex shrink-0 border-t border-calendar-grid bg-background text-xs leading-5 font-semibold text-muted-foreground',
        CALENDAR_LAYER_CLASS.sticky,
      )}
      style={{ height: AXIS_HEIGHT }}
    >
      <div
        role="columnheader"
        className={cn(
          'sticky left-0 shrink-0 truncate border-b border-calendar-grid bg-background p-2 text-center',
          CALENDAR_LAYER_CLASS.sticky,
        )}
        style={NAME_WIDTH}
        title={label ?? undefined}
      >
        {label ?? 'Mitarbeiter'}
      </div>
      <div
        role="columnheader"
        aria-label="Uhrzeit"
        className={cn('flex min-w-0 flex-1 border-b border-calendar-grid', label && 'bg-calendar-cell-off')}
      >
        {HOURS.map((hour) => (
          <div key={hour} className="flex min-w-0 flex-1 items-center border-l border-calendar-grid">
            <span className={figureClass('entry', 'flex-1 whitespace-nowrap ml-1')}>
              {String(hour).padStart(2, '0')}
              {hourWidth && hourWidth < 44 ? '' : ':00'}
            </span>
            {subdivisions === 4 && <span className="flex-1 tabular-nums">:15</span>}
            {subdivisions >= 2 && <span className="flex-1 tabular-nums">:30</span>}
            {subdivisions === 4 && <span className="flex-1 tabular-nums">:45</span>}
          </div>
        ))}
      </div>
    </div>
  );
});

export const DAY_ROWS_CLASS = 'relative isolate flex flex-1 flex-col';

export const timelineNameProps = {
  className: cn(
    'sticky left-0 flex min-w-0 shrink-0 flex-col justify-center gap-1.5 border-b border-calendar-grid bg-background py-2 pr-2 text-xs',
    CALENDAR_LAYER_CLASS.sticky,
  ),
  style: NAME_WIDTH,
};

/** A field worker's touch target needs more than the tray (`--calendar-track` in app/globals.css). */
const TRAY_HEIGHT = 'var(--calendar-track, 32px)';
const trayOffset = (untimed: boolean) => (untimed ? TRAY_HEIGHT : '0px');

export function timelineRowProps(lanes: number, untimed: boolean) {
  const minHeight = `calc(${trayOffset(untimed)} + ${lanes * DAY_LANE_HEIGHT}px)`;
  return {
    className: 'group/row flex flex-1',
    style: { minHeight, maxHeight: `max(${minHeight}, ${DAY_LANE_HEIGHT * 3}px)` },
  };
}

type TimelineStyle = CSSProperties & Record<'--calendar-hour-width' | '--calendar-subline-width', string>;
export function timelineStyle(hourWidth?: number): TimelineStyle {
  return {
    '--calendar-hour-width': hourWidth ? `${hourWidth}px` : 'calc(100% / 24)',
    '--calendar-subline-width': hourWidth ? `${hourWidth / (hourWidth >= 220 ? 4 : 2)}px` : 'calc(100% / 48)',
  };
}
export const DAY_TIMELINE_CLASS = 'calendar-hour-grid relative min-w-0 flex-1 border-b border-calendar-grid';

export const timelineTrayProps = {
  className: 'sticky flex max-w-full items-center gap-1 overflow-x-hidden px-1',
  style: { left: DAY_NAME_COLUMN_PX, width: 'min(100%, 100vw)', height: TRAY_HEIGHT },
};

export function timelineLane(lane: number, count: number, untimed: boolean) {
  const tray = trayOffset(untimed);
  return {
    laneTop: `calc(${tray} + (100% - ${tray}) * ${lane / count} + 3px)`,
    laneHeight: `calc((100% - ${tray}) / ${count} - 6px)`,
  };
}

/** A minimum hit width never changes the interval or the point a resize starts from. */
export function timelineBox(
  { startMinutes, endMinutes }: Pick<TimedItem, 'startMinutes' | 'endMinutes'>,
  hourWidth: number,
  top: string,
  height: string,
) {
  const extent = ((endMinutes - startMinutes) / 60) * hourWidth;
  return {
    extent,
    style: {
      left: (startMinutes / 60) * hourWidth,
      width: Math.max(DAY_MIN_ITEM_WIDTH, extent),
      top,
      height,
    },
  };
}

export function timelineExtent(extent: number, kind: 'visit' | 'actual') {
  return (
    extent < DAY_MIN_ITEM_WIDTH && (
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute bottom-0 left-0 h-1',
          kind === 'actual' ? 'bg-calendar-actual-border' : 'bg-calendar-planning-strong',
        )}
        style={{ width: Math.max(2, extent) }}
      />
    )
  );
}

export function timelineHandle(
  edge: 'start' | 'end',
  kind: 'visit' | 'actual',
  onPointerDown: React.PointerEventHandler<HTMLSpanElement>,
) {
  return (
    <span
      role="presentation"
      className={cn('absolute inset-y-0 w-6 cursor-ew-resize', edge === 'start' ? '-left-2' : '-right-2')}
      onPointerDown={onPointerDown}
    >
      <span
        className={cn(
          'absolute inset-y-0 w-2 opacity-0 transition-opacity',
          edge === 'start' ? 'left-2' : 'right-2',
          kind === 'actual'
            ? 'group-hover/block:opacity-100 group-focus-visible/block:opacity-100 bg-calendar-actual-border'
            : 'bg-calendar-planning-strong group-hover/card:opacity-60',
        )}
      />
    </span>
  );
}

/** The dot can overhang the rail, but must disappear once its line passes behind the names. */
function watchNowLine(line: HTMLDivElement | null) {
  const root = line?.closest('[data-calendar-scroll-container]');
  const dot = line?.firstElementChild;
  if (!line || !root || !(dot instanceof HTMLElement)) return;
  const observer = new IntersectionObserver(
    ([entry]) => {
      dot.hidden = !entry?.intersectionRatio;
    },
    // Edge contact counts as intersecting. Report the first visible fraction of the line.
    { root, rootMargin: `0px 0px 0px -${DAY_NAME_COLUMN_PX}px`, threshold: Number.EPSILON },
  );
  observer.observe(line);
  return () => observer.disconnect();
}

/** The line scrolls with the hours. Its disc sticks to the bottom edge of the axis. */
export function NowIndicator({ offset }: { offset: number }) {
  return (
    <div
      aria-hidden="true"
      ref={watchNowLine}
      data-calendar-now=""
      className="pointer-events-none absolute inset-y-0 bg-calendar-now transition-none"
      style={{ left: Math.round(offset) - 1, width: 2 }}
    >
      <div
        className={cn('sticky size-2 rounded-full bg-calendar-now', CALENDAR_LAYER_CLASS.overlay)}
        style={{ top: AXIS_HEIGHT, marginLeft: -3 }}
      />
    </div>
  );
}
