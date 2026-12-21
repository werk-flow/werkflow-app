import { cn } from '@/lib/utils';

import { CALENDAR_LAYER_CLASS } from '../surface/layers';

// The boxes of the day's hour axis. The day view and its loading screen take
// the same ones, so a box that changes changes both.

export const DAY_HEADER_CLASS = cn('sticky top-0 flex shrink-0 bg-background', CALENDAR_LAYER_CLASS.sticky);

export const DAY_CORNER_CLASS = cn(
  'sticky left-0 flex shrink-0 items-end truncate border-b border-r border-calendar-grid bg-background px-3 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground',
  CALENDAR_LAYER_CLASS.sticky,
);

export const DAY_AXIS_CLASS = 'relative h-9 shrink-0 border-b border-calendar-grid';

export const DAY_ROWS_CLASS = 'relative flex flex-1 flex-col';

export const DAY_ROW_HEADING_CLASS = cn(
  'sticky left-0 flex shrink-0 flex-col justify-center gap-0.5 border-b border-r border-calendar-grid bg-background px-3 py-1',
  CALENDAR_LAYER_CLASS.sticky,
);

export const DAY_TIMELINE_CLASS = 'calendar-hour-grid relative shrink-0 border-b border-calendar-grid';

type TimelineStyle = React.CSSProperties &
  Record<'--calendar-hour-width' | '--calendar-subline-width', string>;

/** The width of a person's timeline and the distance of its hour lines, which `calendar-hour-grid` draws. */
export function timelineStyle(width: number | undefined, hour: string, subline: string): TimelineStyle {
  return { width, '--calendar-hour-width': hour, '--calendar-subline-width': subline };
}
