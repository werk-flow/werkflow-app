'use client';

import { PlainButton } from '@/components/ui/plain-button';
import { memo } from 'react';
import { ArrowDown, ArrowUp, Clock, Coffee } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  shownActivityKind,
  timeBlockFocusKey,
  type CalendarWorkBlock,
} from '@/lib/time-tracking/calendar-blocks';
import { formatDuration } from '@/lib/time-tracking/helpers';
import type { EntryChangeRequestMap } from '@/lib/time-tracking/types';
import { TIME_ACTIVITY_LABELS } from '@/lib/time-tracking/types';
import { DAY_MIN_ITEM_WIDTH } from '@/lib/calendar/day-layout';
import type { TimeBlockSegment } from '@/lib/calendar/day-rows';
import { formatMinutesOfDay } from '@/lib/calendar/drag-math';
import { figureClass } from '@/components/ui/figure';

export type TimeBlockProps = {
  block: CalendarWorkBlock;
  segments: TimeBlockSegment[];
  startMinutes: number;
  endMinutes: number;
  hourWidth: number;
  laneTop: string;
  laneHeight: string;
  changeRequestMap: EntryChangeRequestMap;
  showName: string | null;
  canManage: boolean;
  onOpen: (block: CalendarWorkBlock) => void;
  onPointerDownMove: (event: React.PointerEvent<HTMLButtonElement>, block: CalendarWorkBlock) => void;
  onPointerDownEdge: (
    event: React.PointerEvent<HTMLSpanElement>,
    block: CalendarWorkBlock,
    edge: 'start' | 'end',
  ) => void;
};

/** The elapsed minutes of one segment type: the block's work or its breaks. Whole milliseconds add up exactly. */
function segmentMinutes(segments: TimeBlockSegment[], type: TimeBlockSegment['type']): number {
  const elapsedMs = segments
    .filter((segment) => segment.type === type)
    .reduce((total, segment) => total + segment.elapsedMs, 0);
  return elapsedMs / 60_000;
}

/** A break of the block, with its cup once it is wide enough to show one; a block that is only a break says „Pause“. */
function breakMark(
  segment: TimeBlockSegment,
  startMinutes: number,
  hourWidth: number,
  isOnlyBreak: boolean,
): React.JSX.Element | false {
  return (
    segment.type === 'break' && (
      <span
        key={segment.id}
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 flex items-center justify-center border-l border-calendar-actual-border bg-calendar-break text-calendar-break-foreground"
        style={{
          left: ((segment.startMinutes - startMinutes) / 60) * hourWidth,
          width: Math.max(4, ((segment.endMinutes - segment.startMinutes) / 60) * hourWidth),
        }}
      >
        {!isOnlyBreak && ((segment.endMinutes - segment.startMinutes) / 60) * hourWidth > 28 && (
          <Coffee className="size-3 opacity-70" />
        )}
      </span>
    )
  );
}

/** The block's text: the span and duration when it is wide enough, else its activity and duration. */
function blockText(facts: {
  block: CalendarWorkBlock;
  compact: boolean;
  pendingDelete: boolean;
  hasRequest: boolean;
  startMinutes: number;
  recordedEndMinutes: number;
  duration: string;
  isOnlyBreak: boolean;
  activityLabel: string;
}): React.JSX.Element {
  const { block, compact, pendingDelete, hasRequest, startMinutes, recordedEndMinutes } = facts;
  const { duration, isOnlyBreak, activityLabel } = facts;
  return (
    <span
      className={cn(
        'pointer-events-none relative z-10 flex min-w-0 items-center gap-1',
        compact ? 'px-2' : 'px-3',
      )}
    >
      {!compact &&
        (pendingDelete ? (
          <ArrowDown className="size-3 shrink-0" aria-hidden="true" />
        ) : (
          <Clock className="size-3 shrink-0 opacity-70" aria-hidden="true" />
        ))}
      {!compact && (
        <span className="truncate">
          <span className={figureClass('entry')}>
            {formatMinutesOfDay(startMinutes)}–
            {block.isOpen ? 'jetzt' : formatMinutesOfDay(recordedEndMinutes)}
          </span>
          <span className="ml-1 opacity-80">
            {pendingDelete ? 'Löschen' : isOnlyBreak ? `Pause ${duration}` : duration}
          </span>
          {hasRequest && <ArrowUp className="ml-1 inline size-3 opacity-70" aria-hidden="true" />}
        </span>
      )}
      {compact && (
        <span className="min-w-0 text-xs leading-tight">
          <span className="block truncate font-medium">{activityLabel}</span>
          <span className="block truncate tabular-nums">{block.isOpen ? 'läuft' : duration}</span>
        </span>
      )}
    </span>
  );
}

/** The two resize handles; a running block has no end to move. */
function blockEdgeHandles(
  block: CalendarWorkBlock,
  onPointerDownEdge: TimeBlockProps['onPointerDownEdge'],
): React.JSX.Element {
  return (
    <>
      <span
        role="presentation"
        className="absolute inset-y-0 -left-2 w-6 cursor-ew-resize"
        onPointerDown={(event) => {
          event.stopPropagation();
          onPointerDownEdge(event, block, 'start');
        }}
      >
        <span className="absolute inset-y-0 left-2 w-2 opacity-0 transition-opacity group-hover/block:opacity-100 group-focus-visible/block:opacity-100 bg-calendar-actual-border" />
      </span>
      {!block.isOpen && (
        <span
          role="presentation"
          className="absolute inset-y-0 -right-2 w-6 cursor-ew-resize"
          onPointerDown={(event) => {
            event.stopPropagation();
            onPointerDownEdge(event, block, 'end');
          }}
        >
          <span className="absolute inset-y-0 right-2 w-2 opacity-0 transition-opacity group-hover/block:opacity-100 group-focus-visible/block:opacity-100 bg-calendar-actual-border" />
        </span>
      )}
    </>
  );
}

/**
 * One recorded block on the hour axis (P1-24a, package C): work segments in
 * the actual tone, breaks quieter, pending entries hatched in the waiting
 * tone, an open block growing to now. Click opens the entry details; the
 * body drags, the 8px edges resize (24px hit area).
 */
export const TimeBlock = memo(function TimeBlock(props: TimeBlockProps) {
  const { block, segments, startMinutes, endMinutes, hourWidth, laneTop, laneHeight } = props;
  const { changeRequestMap, showName, canManage, onOpen, onPointerDownMove, onPointerDownEdge } = props;
  const pending =
    block.isPending ||
    block.sourceEntries.some((entry) => entry.status === 'pending' || entry.status === 'pending_delete');
  const pendingDelete = block.sourceEntries.some((entry) => entry.status === 'pending_delete');
  const hasRequest = block.sourceEntries.some((entry) => changeRequestMap[entry.id]);
  const recordedWidth = ((endMinutes - startMinutes) / 60) * hourWidth;
  const width = Math.max(DAY_MIN_ITEM_WIDTH, recordedWidth);
  const durationMinutes = segmentMinutes(segments, 'work');
  const breakMinutes = segmentMinutes(segments, 'break');
  const activityKind = shownActivityKind(block, segments);
  const isOnlyBreak = !block.isOpen && activityKind === 'break';
  // „08:00–10:00 Pause 2 Std.“ needs more room than a work figure.
  const compact = width < (isOnlyBreak ? 200 : 90);
  const duration = formatDuration(isOnlyBreak ? breakMinutes : durationMinutes);
  const activityLabel = TIME_ACTIVITY_LABELS[activityKind];
  // A short block has a readable hit area; the bottom rule retains its true time extent.
  const recordedEndMinutes = segments.reduce(
    (latest, segment) => Math.max(latest, segment.endMinutes),
    startMinutes,
  );
  const span = `${formatMinutesOfDay(startMinutes)} bis ${block.isOpen ? 'jetzt' : formatMinutesOfDay(recordedEndMinutes)}`;
  const counted = isOnlyBreak
    ? `${span}, Pause ${duration}`
    : `Arbeitszeit ${span}, ${activityLabel}, ${duration}${breakMinutes > 0 ? `, Pause ${formatDuration(breakMinutes)}` : ''}`;
  const label = `${showName ? `${showName}, ` : ''}${counted}${pendingDelete ? ', Löschung ausstehend' : pending ? ', Freigabe ausstehend' : ''}`;
  return (
    <PlainButton
      focusAppearance="surface"
      type="button"
      data-time-block={block.id}
      data-focus-key={timeBlockFocusKey(block)}
      data-pending={pending || undefined}
      aria-label={label}
      title={label}
      className={cn(
        'group/block absolute flex items-center overflow-hidden rounded-md border text-left text-xs outline-none transition-shadow',
        pending
          ? 'border-warning-line bg-warning-soft text-warning-soft-foreground'
          : 'border-calendar-actual-border bg-calendar-actual text-calendar-actual-foreground',
        block.isOpen && 'border-dashed',
        canManage ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
      )}
      style={{ left: (startMinutes / 60) * hourWidth, width, top: laneTop, height: laneHeight }}
      onClick={() => onOpen(block)}
      onPointerDown={(event) => {
        if (canManage) onPointerDownMove(event, block);
      }}
    >
      {segments.map((segment) => breakMark(segment, startMinutes, hourWidth, isOnlyBreak))}
      {recordedWidth < DAY_MIN_ITEM_WIDTH && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 h-1 bg-calendar-actual-border"
          style={{ width: Math.max(2, recordedWidth) }}
        />
      )}
      {pending && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(-45deg,transparent,transparent_4px,var(--warning)_4px,var(--warning)_5px)] opacity-30"
        />
      )}
      {blockText({
        block,
        compact,
        pendingDelete,
        hasRequest,
        startMinutes,
        recordedEndMinutes,
        duration,
        isOnlyBreak,
        activityLabel,
      })}
      {canManage && blockEdgeHandles(block, onPointerDownEdge)}
    </PlainButton>
  );
});
