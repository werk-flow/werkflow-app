'use client';

import { CalendarMonthVisit, CalendarMonthWorkBlock } from '@/components/shared/calendar-month';
import { isStartedOccurrence } from '@/lib/calendar/board';
import { formatMinutesOfDay, formatRecordedMinute } from '@/lib/calendar/drag-math';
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
import { useClock } from '../surface/use-now-tick';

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
    <CalendarMonthVisit
      job={job}
      conflict={conflict}
      lane={lane}
      full={full}
      draggable={draggable}
      locked={isStartedOccurrence(job, nowTick)}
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
  const movable = draggable && canManage && !item.block.isOpen;
  const what = isAdminOrManager ? item.name : 'Arbeitszeit';
  const time = `${formatRecordedMinute(item.startMinutes)}–${item.block.isOpen ? 'jetzt' : formatRecordedMinute(item.endMinutes)}`;
  const workTime = blockWorkTime(item.block, nowTick, organizationSettings);
  return (
    <CalendarMonthWorkBlock
      lane={lane}
      full={full}
      blockId={item.block.id}
      focusKey={timeBlockFocusKey(item.block)}
      pending={pendingBlock(item.block)}
      movable={movable}
      what={what}
      time={time}
      workTime={workTime}
      onClick={() =>
        onSessionClick(createSessionFromCalendarBlock(item.block, new Date(clock()), organizationSettings))
      }
      onPointerDown={(event) => {
        if (!movable) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const label = `${what} ${formatMinutesOfDay(item.startMinutes)}–${formatMinutesOfDay(item.endMinutes)}`;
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
    />
  );
}

/** One line in a month day cell: a visit card or a recorded work block, each a drag source for managers. */
export function MonthCellEntry(props: MonthCellEntryProps): React.JSX.Element {
  const clock = useClock();
  const { item } = props;
  return item.kind === 'job' ? monthVisitCard(props, item) : monthBlockLine(props, item, clock);
}
