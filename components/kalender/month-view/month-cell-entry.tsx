'use client';

import { PlainButton } from '@/components/ui/plain-button';
import { Clock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isStartedOccurrence } from '@/lib/calendar/board';
import { formatMinutesOfDay } from '@/lib/calendar/drag-math';
import type { MonthCellItem } from '@/lib/calendar/month-cell-items';
import {
  createSessionFromCalendarBlock,
  timeBlockFocusKey,
  type CalendarWorkBlock,
} from '@/lib/time-tracking/calendar-blocks';
import { formatDuration } from '@/lib/time-tracking/helpers';
import type { OrganizationTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { InteractiveCalendarSession } from '@/lib/time-tracking/types';
import type { CalendarSurfaceActions } from '../board/types';
import type { DragSession } from '../drag-engine/drag-engine';
import { buildEditableBreaks, getBlockWorkMinutes } from '../entry-details-timeline';
import { CalendarCard } from '../surface/calendar-card';
import { useClock } from '../surface/use-now-tick';
import { figureClass } from '@/components/ui/figure';

type MonthCellEntryProps = {
  item: MonthCellItem;
  conflict?: boolean;
  /** The popover's full list uses taller rows than the cell. */
  full: boolean;
  lane?: number | undefined;
  draggable: boolean;
  /** A recorded block the caller may move (`canManageBlock`); false for a visit. */
  canManage: boolean;
  isAdminOrManager: boolean;
  nowTick: number;
  organizationSettings: OrganizationTimeTrackingSettings;
  actions: CalendarSurfaceActions;
  startDrag: (event: React.PointerEvent, session: DragSession) => void;
  onSessionClick: (session: InteractiveCalendarSession) => void;
};

/** A visit's line: the card, a drag source that keeps the first assigned person. */
function monthVisitCard(
  { conflict = false, draggable, full, lane, nowTick, actions, startDrag }: MonthCellEntryProps,
  { job }: Extract<MonthCellItem, { kind: 'job' }>,
): React.JSX.Element {
  const sourceUserId = job.assignedUserIds[0] ?? null;
  return (
    <CalendarCard
      job={job}
      conflict={conflict}
      style={{ gridRow: lane === undefined ? undefined : lane + 1 }}
      size="month"
      compact={!full}
      draggable={draggable}
      locked={isStartedOccurrence(job, nowTick)}
      className={cn('w-full', full ? 'h-7' : 'h-6')}
      onOpen={(element) => actions.onOpenCard(job, element, null)}
      onPointerDown={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        startDrag(event, {
          payload: {
            kind: 'occurrence',
            job,
            sourceEmployeeRecordId: job.assignedEmployeeRecordIds?.[0] ?? null,
            sourceUserId,
            sourceDate: job.plannedDate ?? '',
          },
          ghost: {
            label: job.title,
            secondary: job.plannedTime ?? undefined,
            width: Math.min(rect.width, 200),
            height: rect.height,
          },
          pointerOffset: { x: Math.min(event.clientX - rect.left, 200), y: event.clientY - rect.top },
        });
      }}
    />
  );
}

/** The block's working time as its details name it. */
function blockWorkTime(
  block: CalendarWorkBlock,
  nowTick: number,
  settings: OrganizationTimeTrackingSettings,
): string {
  const now = new Date(nowTick);
  const { breaks = [] } = createSessionFromCalendarBlock(block, now, settings);
  const blockEnd = block.end ? new Date(block.end) : now;
  return formatDuration(getBlockWorkMinutes(new Date(block.start), blockEnd, buildEditableBreaks(breaks)));
}

export function pendingBlock(block: CalendarWorkBlock): boolean {
  return (
    block.isPending ||
    block.sourceEntries.some((entry) => entry.status === 'pending' || entry.status === 'pending_delete')
  );
}

/** A recorded block's line: opens the session and, for those who may manage it, drags to another day. */
function monthBlockLine(
  {
    draggable,
    canManage,
    full,
    lane,
    isAdminOrManager,
    nowTick,
    organizationSettings,
    startDrag,
    onSessionClick,
  }: MonthCellEntryProps,
  item: Extract<MonthCellItem, { kind: 'block' }>,
  clock: () => number,
): React.JSX.Element {
  const pending = pendingBlock(item.block);
  const what = isAdminOrManager ? item.name : 'Arbeitszeit';
  const time = `${formatMinutesOfDay(item.startMinutes)}–${item.block.isOpen ? 'jetzt' : formatMinutesOfDay(item.endMinutes)}`;
  const label = `${what} ${time}`;
  const workTime = blockWorkTime(item.block, nowTick, organizationSettings);
  return (
    <PlainButton
      type="button"
      focusAppearance="surface"
      style={{ gridRow: lane === undefined ? undefined : lane + 1 }}
      data-time-block={item.block.id}
      data-focus-key={timeBlockFocusKey(item.block)}
      className={cn(
        'flex h-6 w-full min-w-0 items-center gap-1 rounded-sm border px-1.5 text-left text-xs',
        pending
          ? 'border-warning-line bg-warning-soft text-warning-soft-foreground'
          : 'border-calendar-actual-border bg-calendar-actual text-calendar-actual-foreground',
        draggable && canManage && !item.block.isOpen && 'cursor-grab active:cursor-grabbing',
      )}
      title={`${label}, ${workTime}`}
      aria-label={`${label}, ${workTime}`}
      onClick={() =>
        onSessionClick(createSessionFromCalendarBlock(item.block, new Date(clock()), organizationSettings))
      }
      onPointerDown={(event) => {
        if (!draggable || !canManage || item.block.isOpen) return;
        const rect = event.currentTarget.getBoundingClientRect();
        startDrag(event, {
          payload: {
            kind: 'timeBlock',
            session: createSessionFromCalendarBlock(item.block, new Date(clock()), organizationSettings),
            sourceUserId: item.userId,
            sourceDate: item.dateIso,
            durationMinutes: item.endMinutes - item.startMinutes,
          },
          ghost: { label, width: Math.min(rect.width, 200), height: rect.height },
          pointerOffset: { x: Math.min(event.clientX - rect.left, 200), y: event.clientY - rect.top },
        });
      }}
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

/** One line in a month day cell: a visit card or a recorded work block, each a drag source for managers. */
export function MonthCellEntry(props: MonthCellEntryProps): React.JSX.Element {
  const clock = useClock();
  const { item } = props;
  return item.kind === 'job' ? monthVisitCard(props, item) : monthBlockLine(props, item, clock);
}
