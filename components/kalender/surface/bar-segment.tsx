'use client';

import { ABSENCE_FILL, SchoolMark } from '@/components/shared/calendar-visit';
import { cn } from '@/lib/utils';
import type { BarEdge } from '@/lib/calendar/board-layout';

export type BarTone = 'absence' | 'absence-pending' | 'holiday' | 'closure' | 'note';

const TONE_CLASS: Record<BarTone, string> = {
  absence: ABSENCE_FILL,
  'absence-pending': cn(ABSENCE_FILL, 'border border-dashed border-calendar-absence-pending-border'),
  holiday: 'bg-calendar-holiday text-calendar-holiday-foreground',
  closure: 'bg-calendar-holiday text-calendar-holiday-foreground',
  note: 'border border-dashed border-calendar-note-border bg-calendar-note text-calendar-note-foreground',
};

const EDGE_CLASS: Record<BarEdge, string> = {
  single: 'rounded-sm',
  start: 'rounded-l-sm',
  middle: '',
  end: 'rounded-r-sm',
};

/**
 * One segment of a bar that may continue into the next cell (absences and
 * holidays in the month grid, multi-day occurrences split by hidden
 * weekends). Joined edges keep the eye reading one bar across cells.
 */
export function BarSegment({
  tone,
  edge,
  label,
  phone,
  school,
  showLabel = true,
  className,
  title,
  startDate,
}: {
  tone: BarTone;
  edge: BarEdge;
  label: string;
  /** Only the first visible segment carries the label by default. */
  phone?: boolean;
  school?: boolean;
  showLabel?: boolean;
  className?: string;
  title?: string;
  /** The bar's true first date, so a test can find one absence by its start. */
  startDate?: string | undefined;
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex h-5 min-w-0 items-center px-1.5 text-xs font-medium leading-none',
        TONE_CLASS[tone],
        EDGE_CLASS[edge],
        className,
      )}
      title={title ?? label}
      data-calendar-bar={tone}
      data-bar-start={startDate}
    >
      {school && phone && <span className="w-24 shrink-0 text-action">ganztags</span>}
      {school && showLabel && <SchoolMark />}
      {showLabel &&
        (school && !phone ? (
          <span className="flex min-w-0 flex-col gap-1">
            <span className="truncate">{label}</span>
            <span>ganztags</span>
          </span>
        ) : (
          <span className={phone ? 'min-w-0 wrap-anywhere text-action' : 'truncate'}>{label}</span>
        ))}
    </div>
  );
}
