'use client';

import { PlainButton } from '@/components/ui/plain-button';
import { forwardRef, type ReactNode } from 'react';
import { StatusPill } from '@/components/ui/badge';
import { Marker } from '@/components/ui/marker';
import {
  SERIES_MARK,
  visitFrame,
  visitPlace,
  calendarVisitTitle,
  calendarVisitTime,
  type VisitFamily,
  type WeekVisitSize,
} from '@/components/shared/calendar-visit';
import { visitInterval } from '@/lib/calendar/visit-overlaps';
import { cn, formatBerlinTime } from '@/lib/utils';
import {
  CALENDAR_DISPATCH_STATE_LABELS,
  isNoteEntry,
  type CalendarDispatchState,
} from '@/lib/calendar/board';
import { PLANNING_OCCURRENCE_STATUS_LABELS } from '@/lib/planning/types';
import type { CalendarJob } from '@/lib/jobs/types';
import { MATERIAL_UNRESERVED_LABEL } from '@/lib/dispatch/readiness';
import { unavailabilityLabel, unavailableAssignees, type BoardPeople } from '@/lib/calendar/board-model';

type CalendarCardSize = 'phone' | 'board' | 'day' | 'month';
export type VisitDetails = { dispatch: CalendarDispatchState; material: boolean };

export function visitDetails(
  job: CalendarJob,
  dispatch: CalendarDispatchState,
  material: boolean,
): VisitDetails | undefined {
  return job.entryKind === 'internal' ? undefined : { dispatch, material };
}

export function visitChips(details: VisitDetails) {
  return (
    <>
      <StatusPill domain="calendarDispatch" state={details.dispatch} size="xs" wrap>
        {CALENDAR_DISPATCH_STATE_LABELS[details.dispatch]}
      </StatusPill>
      {details.material && (
        <Marker name="material" secondary wrap>
          {MATERIAL_UNRESERVED_LABEL}
        </Marker>
      )}
    </>
  );
}

export function unavailableAssigneeWarnings(job: CalendarJob, people: BoardPeople) {
  const chips = unavailableAssignees(job, people).map(
    ({ reason, name }) => `${unavailabilityLabel(reason)}: ${name}`,
  );
  return { chips, alert: chips.length ? chips.join(', ') : undefined };
}

/** Customer and place in one line, the way the office reads a card. */
function cardSubtitle(
  job: Pick<CalendarJob, 'clientName' | 'location' | 'clientAddress' | 'projectName'>,
): string {
  return (
    [job.clientName, job.location ?? job.clientAddress].filter(Boolean).join(', ') || job.projectName || ''
  );
}

export function cardTime(job: CalendarJob): string {
  if (!job.plannedTime) return 'ganztägig';
  if (job.startAt && job.endAt) return visitInterval(new Date(job.startAt), new Date(job.endAt));
  if (job.endAt) return `${job.plannedTime}–${formatBerlinTime(job.endAt)}`;
  const minutes = job.estimatedDurationMinutes ?? 0;
  const hours = minutes / 60;
  const duration =
    minutes <= 0
      ? ''
      : minutes < 60
        ? ` · ${minutes} min`
        : ` · ${hours.toLocaleString('de-DE', { maximumFractionDigits: 1 })} h`;
  return `${job.plannedTime}${duration}`;
}

export type CalendarCardProps = {
  job: CalendarJob;
  size: CalendarCardSize;
  /** Only the week grid. The phone day list also uses the board size. */
  week?: WeekVisitSize | undefined;
  chips?: readonly string[];
  details?: VisitDetails | undefined;
  conflict?: boolean;
  running?: boolean;

  /** „Kompakt“ keeps three lines and replaces chips with one warning. In a month cell the title takes priority over the number. */
  compact?: boolean;
  selected?: boolean;
  /** A linked assignment of the same occurrence is hovered elsewhere. */
  linked?: boolean;
  draggable?: boolean;
  /** A started or past occurrence: shown as history, never a drag source (P1-11). */
  locked?: boolean;
  /**
   * A warning the card always says, such as a person who left: part of its
   * accessible name, and an icon where the one-line card has no chip row.
   */
  alert?: string | undefined;
  onPointerDown?: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onOpen?: (element: HTMLButtonElement) => void;
  onHoverLink?: (occurrenceId: string | null) => void;
  className?: string;
  style?: React.CSSProperties;
  /** Extra content such as an edge handle. */
  children?: ReactNode;
  'aria-label'?: string;
  'data-occurrence-id'?: string;
  'data-employee-record-id'?: string;
};

function cardPresentation(props: CalendarCardProps) {
  const { job, size, conflict, running, locked, details, alert, compact = false } = props;
  const inactive = job.occurrenceStatus ? PLANNING_OCCURRENCE_STATUS_LABELS[job.occurrenceStatus] : undefined;
  const family: VisitFamily = conflict
    ? 'problem'
    : running
      ? 'running'
      : job.executionState === 'interrupted' || job.executionState === 'execution_complete'
        ? 'waiting'
        : 'planned';
  const signal = [
    details?.dispatch === 'rueckfrage' && CALENDAR_DISPATCH_STATE_LABELS.rueckfrage,
    details?.material && MATERIAL_UNRESERVED_LABEL,
    alert,
  ]
    .filter(Boolean)
    .join(', ');

  const note = isNoteEntry(job);
  const subtitle = cardSubtitle(job);
  const number = size === 'month' && job.jobNumber ? `, ${job.jobNumber}` : '';
  const oneLine = size === 'month' || (size === 'day' && compact);
  const day = size === 'day' && !oneLine;

  const time = cardTime(job);
  const label = props['aria-label'] ?? [job.title + number, time, subtitle].filter(Boolean).join(', ');

  const name = [
    label,
    conflict && 'Konflikt',
    running && 'Läuft',
    inactive,
    job.seriesId && 'Serientermin',
    locked && 'begonnen oder vergangen',
    signal,
  ]
    .filter(Boolean)
    .join(', ');
  const frame = visitFrame(
    family,
    oneLine ? 'line' : size === 'phone' ? 'phone' : day ? 'day' : (props.week ?? 'board'),
    note,
    Boolean(inactive),
  );
  return { name, frame, family, oneLine, day, note, signal, subtitle, time, inactive };
}

function visitExtras({ compact, chips = [], details, size, week }: CalendarCardProps) {
  return (
    !compact &&
    (chips.length > 0 || details) && (
      <span
        className={cn('flex min-w-0 flex-wrap gap-1 wrap-anywhere', !week && 'pt-0.5')}
        style={size === 'board' ? { marginInline: 'clamp(-6px, 100% - 96px, 0px)' } : undefined}
      >
        {chips.map((chip) => (
          <span key={chip} className="text-warning-text">
            {chip}
          </span>
        ))}
        {details && visitChips(details)}
      </span>
    )
  );
}

function cardContent(props: CalendarCardProps, presentation: ReturnType<typeof cardPresentation>) {
  const { job, size, compact = false, locked = false, week } = props;
  const { family, note, day, inactive, signal, oneLine, subtitle, time } = presentation;
  const place = job.location ?? job.clientAddress;

  const title = calendarVisitTitle({
    family,
    title: job.title,
    note,
    day,
    locked,
    inactive,
    week,
    series: !week && Boolean(job.seriesId),
    alert: day || compact || oneLine ? signal : undefined,
    number: size === 'month' ? job.jobNumber : null,
    compact,
  });
  if (oneLine) return title;
  const extra = visitExtras(props);
  const when = job.plannedTime ? (
    calendarVisitTime(family, time, Boolean(inactive), week ?? (size === 'phone' ? 'phone' : 'entry'))
  ) : (
    <span className="text-muted-foreground">{time}</span>
  );
  if (day)
    return (
      <>
        {title}
        {job.plannedTime && when}
        <span className="flex min-w-0 flex-col text-muted-foreground">
          {job.clientName && <span className="truncate">{job.clientName}</span>}
          {place && <span className="truncate">{place}</span>}
          {!place && !job.clientName && <span className="truncate">{subtitle}</span>}
        </span>
        {extra}
      </>
    );
  const location = (
    <span className={cn('truncate text-muted-foreground', visitPlace(week))} title={subtitle}>
      {subtitle || job.jobNumber}
    </span>
  );
  if (size === 'phone')
    return (
      <>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="w-24 shrink-0">{when}</span>
          <span className="flex w-28 min-w-0 grow flex-col">
            <span className="text-action">{title}</span>
            {location}
          </span>
          {props.conflict && (
            <span className="ml-auto text-foreground">
              <Marker name="conflict" secondary>
                Konflikt
              </Marker>
            </span>
          )}
        </span>
        {extra}
      </>
    );
  return (
    <>
      {title}
      {week && job.seriesId ? (
        <span className="flex min-w-0 items-center justify-between gap-1">
          {location}
          {SERIES_MARK}
        </span>
      ) : (
        location
      )}
      {when}
      {extra}
    </>
  );
}

export const CalendarCard = forwardRef<HTMLButtonElement, CalendarCardProps>(
  function CalendarCard(props, ref) {
    const { job, size, onOpen, onHoverLink, locked } = props;
    const presentation = cardPresentation(props);
    const { inactive, family, frame, name } = presentation;
    const inert = inactive || locked;
    return (
      <PlainButton
        focusAppearance="surface"
        ref={ref}
        type="button"
        data-calendar-card={size}
        data-occurrence-id={props['data-occurrence-id'] ?? job.occurrenceId ?? job.id}
        data-employee-record-id={props['data-employee-record-id']}
        // A move that is taken back renders the card anew; a closing dialog finds it again by this key.
        data-focus-key={`calendar-card:${size}:${props['data-occurrence-id'] ?? job.occurrenceId ?? job.id}:${props['data-employee-record-id'] ?? ''}`}
        data-locked={locked ? '' : undefined}
        data-visit-family={inactive ? 'inactive' : family}
        aria-label={name}
        className={cn(
          frame,
          !inert &&
            props.draggable &&
            'cursor-grab active:cursor-grabbing hover:bg-calendar-planning-border/40',
          props.selected && 'ring-2 ring-ring',
          props.linked && 'shadow-[0_0_0_2px_var(--calendar-planning-strong)]',
          props.className,
        )}
        style={props.style}
        onPointerDown={!inert && props.draggable ? props.onPointerDown : undefined}
        onClick={(event) => onOpen?.(event.currentTarget)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpen?.(event.currentTarget);
          }
        }}
        onMouseEnter={() => onHoverLink?.(job.occurrenceId ?? null)}
        onMouseLeave={() => onHoverLink?.(null)}
        onFocus={() => onHoverLink?.(job.occurrenceId ?? null)}
        onBlur={() => onHoverLink?.(null)}
      >
        {cardContent(props, presentation)}
        {props.children}
      </PlainButton>
    );
  },
);
