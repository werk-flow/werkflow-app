'use client';

import { InitialsStack } from '@/components/ui/avatar';
import { getNameInitials } from '@/lib/members/profile-name';
import { Plus } from 'lucide-react';
import { PlainButton } from '@/components/ui/plain-button';
import { isStartedOccurrence } from '@/lib/calendar/board';
import { DAY_TRAY_HEIGHT, travelGaps } from '@/lib/calendar/day-layout';
import { dayRowLabel, isDayRowOff } from '@/lib/calendar/day-row-status';
import { formatRefusalDate } from '@/lib/calendar/messages';
import type { OrgRole } from '@/lib/roles';
import type { OrganizationTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { EntryChangeRequestMap, InteractiveCalendarSession } from '@/lib/time-tracking/types';
import { cn } from '@/lib/utils';
import type { DayRow } from '@/lib/calendar/day-rows';
import type { CalendarSurfaceActions } from '../board/types';
import type { useCalendarDrag } from '../drag-engine/drag-engine';
import { useBoardAbsences } from '../board-absences-context';
import { CalendarCard, unavailableAssigneeWarnings } from '../surface/calendar-card';
import { CALENDAR_LAYER_CLASS } from '../surface/layers';
import { dayLaneItem } from './day-lane-item';
import {
  timelineNameProps,
  DAY_TIMELINE_CLASS,
  timelineStyle,
  timelineTrayProps,
  timelineLane,
  timelineRowProps,
} from '@/components/shared/calendar-timeline';
import type { useDayCreateDrag } from './use-day-create-drag';

/** What every row of the day timeline shares: the axis, the caller's rights and the gesture entry points. */
export type DayTimelineProps = {
  dateIso: string;
  hourWidth: number;
  headerLabel: string | null;
  canCreate: boolean;
  draggable: boolean;
  nowTick: number;
  actions: CalendarSurfaceActions;
  startDrag: ReturnType<typeof useCalendarDrag>['startDrag'];
  createDrag: ReturnType<typeof useDayCreateDrag>;
  currentUserRole: OrgRole;
  currentUserId: string;
  changeRequestMap: EntryChangeRequestMap;
  onSessionClick: (session: InteractiveCalendarSession) => void;
  organizationSettings: OrganizationTimeTrackingSettings;
};

/** The sticky name cell with its plan button and day note. */
function dayRowHeader(
  { row, dateIso, canCreate, actions }: DayTimelineProps & { row: DayRow },
  label: string | null,
): React.JSX.Element {
  const { model } = row;
  return (
    <div role="rowheader" {...timelineNameProps}>
      <span className="flex min-w-0 items-center gap-2">
        {(model.row || model.userId) && (
          <span aria-hidden="true" className="flex">
            <InitialsStack people={[{ name: model.name, initials: getNameInitials(model.name) }]} />
          </span>
        )}
        <span className="min-w-0">
          <span title={model.name} className="block truncate font-semibold">
            {model.name}
          </span>
          {label && (
            <span title={label} className="block truncate text-muted-foreground">
              {label}
            </span>
          )}
        </span>
        {/* The button presets its person, which the entry dialog takes as a login. */}
        {canCreate && model.userId !== null && (
          <PlainButton
            type="button"
            className="ml-auto shrink-0 rounded-md p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-hover-ghost hover:text-foreground focus-visible:opacity-100 focus-control group-hover/row:opacity-100"
            aria-label={`Termin am ${formatRefusalDate(dateIso)} für ${model.name} planen`}
            onClick={() => actions.onAddEntry({ date: dateIso, userId: model.userId ?? undefined })}
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </PlainButton>
        )}
      </span>
    </div>
  );
}

/** The travel minutes between two visits, where the gap is wide enough to read. */
function travelGapLabel(
  gap: ReturnType<typeof travelGaps>[number],
  hourWidth: number,
): React.JSX.Element | false {
  return (
    ((gap.endMinutes - gap.startMinutes) / 60) * hourWidth > 36 && (
      <span
        key={gap.startMinutes}
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0.5 truncate text-center text-xs tabular-nums text-muted-foreground"
        style={{
          left: (gap.startMinutes / 60) * hourWidth,
          width: ((gap.endMinutes - gap.startMinutes) / 60) * hourWidth,
        }}
      >
        {gap.endMinutes - gap.startMinutes} min
      </span>
    )
  );
}

/**
 * One person's row against the hour axis: the sticky name with its plan
 * button and day note, the timeline with the create overlay, the untimed
 * tray, the travel gaps between visits and the items in their lanes.
 */
export function DayTimelineRow(props: DayTimelineProps & { row: DayRow }): React.JSX.Element {
  const { row, dateIso, hourWidth, headerLabel, canCreate, createDrag } = props;
  const { model, boardDay, lanes, laneCount, untimed } = row;
  const trayHeight = untimed.length > 0 ? DAY_TRAY_HEIGHT : 0;
  const off = isDayRowOff(boardDay);
  const label = dayRowLabel(boardDay);
  const gaps = travelGaps(lanes.filter(({ item }) => item.kind === 'job').map(({ item }) => item));
  return (
    <div
      role="row"
      data-day-row={model.key}
      data-day-row-user={model.userId ?? undefined}
      aria-label={model.name}
      {...timelineRowProps(laneCount, trayHeight)}
    >
      {dayRowHeader(props, label === headerLabel ? null : label)}
      <div
        role="gridcell"
        data-day-timeline=""
        aria-label={`${model.name}, ${formatRefusalDate(dateIso)}${label ? `: ${label}` : ''}`}
        className={cn(
          DAY_TIMELINE_CLASS,
          boardDay?.reason === 'holiday' || boardDay?.reason === 'closure'
            ? 'bg-calendar-holiday'
            : off
              ? 'bg-calendar-cell-off'
              : 'bg-background',
          canCreate && 'cursor-crosshair',
        )}
        style={timelineStyle(hourWidth)}
        onPointerDown={(event) => createDrag.handleCreatePointerDown(event, model.userId)}
        onPointerMove={createDrag.handleCreatePointerMove}
        onPointerUp={createDrag.handleCreatePointerUp}
        onPointerCancel={createDrag.handleCreatePointerCancel}
      >
        <div
          hidden
          data-day-create-overlay=""
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute top-1 bottom-1 rounded-md border border-dashed border-calendar-planning-strong bg-calendar-drop-valid px-1 text-xs tabular-nums text-calendar-planning-foreground',
            CALENDAR_LAYER_CLASS.overlay,
          )}
        />
        {untimed.length > 0 && <DayUntimedTray {...props} />}
        {gaps.map((gap) => travelGapLabel(gap, hourWidth))}
        {lanes.map(({ item, lane }) =>
          dayLaneItem({ ...props, item, ...timelineLane(lane, laneCount, trayHeight) }),
        )}
      </div>
    </div>
  );
}

/** The visits without a time, as compact cards at the top of the row that drag onto the axis. */
function DayUntimedTray({
  row,
  dateIso,
  draggable,
  nowTick,
  actions,
  startDrag,
}: DayTimelineProps & { row: DayRow }): React.JSX.Element {
  const { model, untimed } = row;
  const { people } = useBoardAbsences();
  return (
    <div {...timelineTrayProps} aria-label="Ohne Uhrzeit">
      {untimed.map((job) => (
        <CalendarCard
          key={job.id}
          job={job}
          size="day"
          compact
          alert={unavailableAssigneeWarnings(job, people).alert}
          draggable={draggable}
          locked={isStartedOccurrence(job, nowTick)}
          className="h-6 max-w-56 shrink-0"
          onOpen={(element) => actions.onOpenCard(job, element, model.row)}
          onPointerDown={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            startDrag(event, {
              payload: { kind: 'untimed', job, sourceDate: dateIso, sourceRowKey: model.key },
              ghost: {
                label: job.title,
                secondary: job.clientName ?? undefined,
                width: Math.min(rect.width, 240),
                height: rect.height,
              },
              pointerOffset: {
                x: Math.min(event.clientX - rect.left, 240),
                y: event.clientY - rect.top,
              },
            });
          }}
        />
      ))}
    </div>
  );
}
