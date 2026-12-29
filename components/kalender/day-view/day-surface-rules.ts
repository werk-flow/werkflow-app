import { formatMinutesOfDay } from '@/lib/calendar/drag-math';
import { edgeResizedSpan } from '@/lib/calendar/day-drag-geometry';
import {
  DEFAULT_VISIT_MINUTES,
  MIN_ITEM_MINUTES,
  instantAtMinutes,
  jobStartMinutes,
  wallMinutesFrom,
} from '@/lib/calendar/day-layout';
import {
  checkParkedContext,
  checkNotAlreadyAssigned,
  checkOccurrenceMovable,
  checkPersonDay,
  checkTimeBlockTarget,
  dayFor,
} from '@/lib/calendar/refusal-checks';
import { calendarRefusalMessage, formatRefusalDate } from '@/lib/calendar/messages';
import { entryBusinessDate } from '@werkflow/domain/time-entries';
import type { CalendarJob } from '@/lib/jobs/types';
import type {
  CalendarDragCell,
  CalendarDragPayload,
  CalendarDragTarget,
  DragModifiers,
} from '../drag-engine/payload';
import type { DragVerdict } from '@/lib/calendar/drag-ghost';
import { dayRowFor, dayRowKey, type DayRowModel } from '@/lib/calendar/day-rows';
import type { DaySurfaceInput } from './use-day-surface';

export function payloadDuration(payload: CalendarDragPayload): number {
  switch (payload.kind) {
    case 'occurrence':
    case 'untimed':
    case 'parked':
      return payload.job.estimatedDurationMinutes ?? DEFAULT_VISIT_MINUTES;
    case 'timeBlock':
      return payload.durationMinutes;
    case 'barEdge':
    case 'resizeJob':
    case 'resizeBlock':
      return 0;
  }
}

/** A planned visit's start and end in minutes of its day. */
export function jobSpanMinutes(job: CalendarJob): { start: number; end: number } {
  const start = jobStartMinutes(job);
  return { start, end: start + (job.estimatedDurationMinutes ?? DEFAULT_VISIT_MINUTES) };
}

/** A valid target's label: the person and the resulting span. */
function dayTimeLabel(name: string, start: number, end: number): string {
  return `${name}, ${formatMinutesOfDay(start)}–${formatMinutesOfDay(end)}`;
}

/** A visit placed on the axis: the board's rules, and the visit stays inside the day. */
function visitVerdict(
  { days, nowMs }: DaySurfaceInput,
  target: CalendarDragCell,
  payload: Extract<CalendarDragPayload, { kind: 'occurrence' | 'untimed' | 'parked' }>,
  modifiers: DragModifiers,
  row: DayRowModel | null,
  name: string,
): DragVerdict {
  const minutes = target.minutes ?? 0;
  const day = dayFor(days, target.employeeRecordId, target.date);
  const duration = payloadDuration(payload);
  if (payload.kind !== 'parked') {
    const movable = checkOccurrenceMovable(payload.job, nowMs());
    if (!movable.ok) return { ok: false, message: movable.message };
  }
  if (payload.kind === 'occurrence' && target.employeeRecordId !== payload.sourceEmployeeRecordId) {
    const assigned = checkNotAlreadyAssigned(
      payload.job,
      target.employeeRecordId,
      payload.sourceEmployeeRecordId,
      name,
    );
    if (!assigned.ok) return { ok: false, message: assigned.message };
  }
  const person = checkPersonDay({
    row: row?.row ?? null,
    day,
    date: target.date,
    allowWarnings: modifiers.fine,
  });
  if (!person.ok) return { ok: false, message: person.message };
  if (minutes + duration > 24 * 60)
    return { ok: false, message: calendarRefusalMessage('outside_day') ?? '' };
  return { ok: true, label: dayTimeLabel(name, minutes, minutes + duration) };
}

/** The preview and the correction draft must fit the same checked span. */
export function checkedBlockSpan(
  { dayStart, dateIso, nowMs }: DaySurfaceInput,
  target: CalendarDragCell,
  payload: Extract<CalendarDragPayload, { kind: 'timeBlock' | 'resizeBlock' }>,
  row: DayRowModel | null,
): { ok: true; startMs: number; endMs: number } | { ok: false; message: string } {
  if (!row || target.userId === null)
    return { ok: false, message: calendarRefusalMessage('time_block_needs_person') ?? '' };
  const minutes = target.minutes ?? 0;
  const session = payload.session;
  const clockInMs = session.clockIn ? new Date(session.clockIn.timestamp).getTime() : dayStart.getTime();
  const clockOutMs = session.clockOut ? new Date(session.clockOut.timestamp).getTime() : nowMs();
  let startMs: number;
  let endMs: number;
  if (payload.kind === 'timeBlock') {
    if (!session.clockIn || !session.clockOut)
      return { ok: false, message: calendarRefusalMessage('clock_out_incomplete') ?? '' };
    startMs = instantAtMinutes(dayStart, minutes);
    const deltaMs = startMs - clockInMs;
    endMs = clockOutMs + deltaMs;
    // The row only knows this Berlin day's entries. A midnight end still closes this day.
    const entries = session.sourceEntries ?? [session.clockIn, session.clockOut];
    if (
      entries.some(({ entryType, timestamp }) => {
        const shifted = new Date(Date.parse(timestamp) + deltaMs).toISOString();
        return entryBusinessDate({ entryType, timestamp: shifted }) !== dateIso;
      })
    )
      return { ok: false, message: calendarRefusalMessage('outside_day') ?? '' };
  } else {
    const next = edgeResizedSpan({
      start: clockInMs,
      end: clockOutMs,
      edge: payload.edge,
      edgeAt: instantAtMinutes(dayStart, minutes),
      minimumLength: MIN_ITEM_MINUTES * 60_000,
    });
    startMs = next.start;
    endMs = next.end;
  }
  const blockId = session.calendarBlockId ?? null;
  const check = checkTimeBlockTarget({
    startMs,
    endMs,
    nowMs: nowMs(),
    targetName: row.name,
    otherBlocks: row.blocks.filter((block) => block.id !== blockId),
  });
  return check.ok ? { ok: true, startMs, endMs } : { ok: false, message: check.message };
}

/**
 * The day view's pre-check for one target: the board's refusal rules plus the
 * time rules (the visit stays inside the day, a recorded block keeps clear of
 * the person's other blocks and of the future). A valid target names the
 * person and the resulting time span.
 */
export function dayTargetVerdict(
  input: DaySurfaceInput,
  target: CalendarDragTarget,
  payload: CalendarDragPayload,
  modifiers: DragModifiers,
): DragVerdict {
  const { rows, nowMs, dateIso, parkingContexts } = input;
  if (payload.kind === 'parked' && target.kind !== 'zone') {
    const parked = checkParkedContext(parkingContexts, payload.job);
    if (!parked.ok) return { ok: false, message: parked.message };
  }
  if (target.kind === 'zone') {
    if (payload.kind === 'occurrence' || payload.kind === 'untimed') return { ok: true, label: 'Parken' };
    return { ok: false, message: calendarRefusalMessage('only_occurrences_park') ?? '' };
  }
  const minutes = target.minutes ?? 0;
  const row = dayRowFor(rows, dayRowKey(target));
  const name = row?.name ?? 'Ohne Zuweisung';
  switch (payload.kind) {
    case 'occurrence':
    case 'untimed':
    case 'parked':
      return visitVerdict(input, target, payload, modifiers, row, name);
    case 'resizeJob': {
      const movable = checkOccurrenceMovable(payload.job, nowMs());
      if (!movable.ok) return { ok: false, message: movable.message };
      const next = edgeResizedSpan({
        ...jobSpanMinutes(payload.job),
        edge: payload.edge,
        edgeAt: minutes,
        minimumLength: MIN_ITEM_MINUTES,
      });
      if (next.end > 24 * 60) return { ok: false, message: calendarRefusalMessage('outside_day') ?? '' };
      return { ok: true, label: dayTimeLabel(name, next.start, next.end) };
    }
    case 'timeBlock':
    case 'resizeBlock': {
      const span = checkedBlockSpan(input, target, payload, row);
      if (!span.ok) return span;
      return {
        ok: true,
        label: dayTimeLabel(
          name,
          wallMinutesFrom(input.dayStart, span.startMs),
          wallMinutesFrom(input.dayStart, span.endMs),
        ),
      };
    }
    case 'barEdge':
      return {
        ok: false,
        message:
          calendarRefusalMessage('all_day_extends_on_board', { date: formatRefusalDate(dateIso) }) ?? '',
      };
    default: {
      const exhaustive: never = payload;
      return exhaustive;
    }
  }
}
