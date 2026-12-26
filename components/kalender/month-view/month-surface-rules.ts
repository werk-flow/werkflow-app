import {
  checkParkedContext,
  checkOccurrenceMovable,
  checkParkable,
  checkTimeBlockTarget,
} from '@/lib/calendar/refusal-checks';
import { calendarRefusalMessage, formatRefusalDate } from '@/lib/calendar/messages';
import type { EntryTimestampUpdate } from '@/lib/calendar/day-layout';
import { daysBetween } from '@/lib/calendar/job-changes';
import { isDateInClosedPeriod } from '@/lib/time-tracking/closed-period-dates';
import { addLocalDays, formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { sessionSourceEntries } from '../day-view/day-surface-drop';
import type { CalendarDragCell, CalendarDragPayload, CalendarDragTarget } from '../drag-engine/payload';
import type { DragVerdict } from '@/lib/calendar/drag-ghost';
import { applyDatePart } from '../entry-details-timeline';
import type { MonthSurfaceInput } from './use-month-surface';

type TimeBlockPayload = Extract<CalendarDragPayload, { kind: 'timeBlock' }>;
type MonthRulesInput = Pick<
  MonthSurfaceInput,
  'blocksByUserDate' | 'closedPeriods' | 'nowMs' | 'parkingContexts'
>;

/**
 * A recorded block's entries on the target day, a Berlin date; none when the block stays where it is.
 * Each keeps its Berlin wall time by the rule of „Eintrag Details“, and an end at 24:00 stays the midnight
 * that closes the block's day. On a device outside Germany the block's cell can be the day beside its
 * Berlin date, so the distance counts from the Berlin date, and a drop back onto the cell moves nothing.
 */
export function monthBlockUpdates(
  { session, sourceUserId, sourceDate }: TimeBlockPayload,
  targetDate: string,
): EntryTimestampUpdate[] {
  if (!session.clockIn || targetDate === sourceDate) return [];
  const days = daysBetween(formatBerlinLocalDate(session.clockIn.timestamp), targetDate);
  if (days === 0) return [];
  return sessionSourceEntries(session, session.clockIn).map(({ id, timestamp }) => {
    const day = new Date(`${addLocalDays(formatBerlinLocalDate(timestamp), days)}T00:00:00`);
    return {
      entryId: id,
      newUserId: sourceUserId,
      newTimestamp: applyDatePart(new Date(timestamp), day).toISOString(),
    };
  });
}

/** Whether a part of the block loses its length to a clock change: 02:00 to 03:00 has none on the day that skips it. */
function losesAPart(recorded: readonly number[], moved: readonly number[]): boolean {
  const lengths = (times: readonly number[]) =>
    times.slice(1).map((time, index) => time - (times[index] ?? time));
  const movedLengths = lengths(moved);
  return lengths(recorded).some((length, index) => length > 0 && (movedLengths[index] ?? 0) <= 0);
}

/** A recorded block moved to another day: it stays closed, out of closed periods and clear of other blocks. */
function monthBlockVerdict(
  { blocksByUserDate, closedPeriods, nowMs }: MonthRulesInput,
  target: CalendarDragCell,
  payload: TimeBlockPayload,
): DragVerdict {
  const dateLabel = formatRefusalDate(target.date);
  const { session } = payload;
  if (!session.clockIn || !session.clockOut)
    return { ok: false, message: 'Offene Arbeitszeit lässt sich nicht verschieben.' };
  if (isDateInClosedPeriod(target.date, closedPeriods))
    return { ok: false, message: calendarRefusalMessage('period_closed') ?? '' };
  const moved = monthBlockUpdates(payload, target.date).map(({ newTimestamp }) => Date.parse(newTimestamp));
  if (moved.length === 0) return { ok: true, label: dateLabel };
  const recorded = sessionSourceEntries(session, session.clockIn).map(({ timestamp }) =>
    Date.parse(timestamp),
  );
  if (losesAPart(recorded, moved))
    return { ok: false, message: calendarRefusalMessage('validation_failed') ?? '' };
  // The cells follow the device's date, so a block of the target's Berlin date can lie in the cell beside it.
  const others = [-1, 0, 1]
    .flatMap(
      (days) => blocksByUserDate.get(`${payload.sourceUserId}:${addLocalDays(target.date, days)}`) ?? [],
    )
    .filter((block) => block.id !== session.calendarBlockId);
  const check = checkTimeBlockTarget({
    startMs: Math.min(...moved),
    endMs: Math.max(...moved),
    nowMs: nowMs(),
    targetName: null,
    otherBlocks: others,
  });
  return check.ok ? { ok: true, label: dateLabel } : { ok: false, message: check.message };
}

/** The month's pre-check for one target: the parked context, the Parkplatz zone, and the movable and time rules. */
export function monthTargetVerdict(
  input: MonthRulesInput,
  target: CalendarDragTarget,
  payload: CalendarDragPayload,
): DragVerdict {
  const { nowMs, parkingContexts } = input;
  if (payload.kind === 'parked' && target.kind !== 'zone') {
    const parked = checkParkedContext(parkingContexts, payload.job);
    if (!parked.ok) return { ok: false, message: parked.message };
  }
  if (target.kind === 'zone') {
    if (payload.kind !== 'occurrence')
      return { ok: false, message: calendarRefusalMessage('only_occurrences_park') ?? '' };
    const parkable = checkParkable(payload.job);
    return parkable.ok ? { ok: true, label: 'Parken' } : { ok: false, message: parkable.message };
  }
  const dateLabel = formatRefusalDate(target.date);
  switch (payload.kind) {
    case 'occurrence': {
      const movable = checkOccurrenceMovable(payload.job, nowMs());
      return movable.ok ? { ok: true, label: dateLabel } : { ok: false, message: movable.message };
    }
    case 'parked':
      return { ok: true, label: dateLabel };
    case 'timeBlock':
      return monthBlockVerdict(input, target, payload);
    case 'untimed':
    case 'barEdge':
    case 'resizeJob':
    case 'resizeBlock':
      return { ok: false, message: 'Diese Änderung gibt es in der Tagesansicht oder auf der Plantafel.' };
    default: {
      const exhaustive: never = payload;
      return exhaustive;
    }
  }
}
