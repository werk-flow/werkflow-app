import { formatBerlinLocalDateTime, resolveBerlinWallTime } from '@werkflow/domain/berlin';
import { toLocalDateString } from '@/lib/utils';
import { minutesOfDay } from './board-layout';
import type { CalendarJob } from '@/lib/jobs/types';
import type { TimeEntry } from '@/lib/time-tracking/types';

/**
 * Pure geometry of the day view (P1-24a, package C): the hour axis, lane
 * packing of overlapping items on it, and the entry updates a moved or
 * resized time block needs. Components only render what this computes.
 */

/** Pixels per hour at zoom 1; the default zoom fits the working hours into the viewport. */
const TIMELINE_BASE_HOUR_WIDTH = 60;
const TIMELINE_VISIBLE_HOURS = 13;
export const TIMELINE_START_HOUR = 5;
export const TIMELINE_MIN_ZOOM = 0.5;
export const TIMELINE_MAX_ZOOM = 4;
export const DAY_LANE_HEIGHT = 96;
export const DAY_TRAY_HEIGHT = 32;
export const DAY_NAME_COLUMN_PX = 160;
export const DEFAULT_VISIT_MINUTES = 240;
export const MIN_ITEM_MINUTES = 15;
/** Visual size only. Recorded duration and drag arithmetic keep their real timestamps. */
export const DAY_MIN_ITEM_WIDTH = 72;

/** The hour width that shows the visible working hours across the given viewport width. */
export function fittedHourWidth(viewportWidth: number, zoom: number): number {
  const fitted = Math.max(TIMELINE_BASE_HOUR_WIDTH, viewportWidth / TIMELINE_VISIBLE_HOURS);
  return fitted * Math.min(TIMELINE_MAX_ZOOM, Math.max(TIMELINE_MIN_ZOOM, zoom));
}

/**
 * `fittedHourWidth` at zoom 1 in CSS, where `100%` is the view's width: a loading screen has the
 * day's width before a script measures it. The margin opens the day at its start hour.
 */
const FITTED_HOUR_CSS = `max(${TIMELINE_BASE_HOUR_WIDTH}px, (100% - ${DAY_NAME_COLUMN_PX}px) / ${TIMELINE_VISIBLE_HOURS})`;
export const FITTED_DAY_CSS = {
  width: `calc(${DAY_NAME_COLUMN_PX}px + 24 * ${FITTED_HOUR_CSS})`,
  marginLeft: `calc(-${TIMELINE_START_HOUR} * ${FITTED_HOUR_CSS})`,
} as const;

export type TimedItem = { key: string; startMinutes: number; endMinutes: number };

export type TimedLaneItem<Item extends TimedItem> = { item: Item; lane: number };

/**
 * Greedy lane packing on the minute axis: items sorted by start take the
 * first lane whose last item ended at or before their start. Overlapping
 * items land side by side, the row grows by the lane count.
 */
export function packTimeLanes<Item extends TimedItem>(
  items: readonly Item[],
  minimumDisplayMinutes = 0,
): { lanes: TimedLaneItem<Item>[]; laneCount: number } {
  const sorted = [...items].sort((a, b) => a.startMinutes - b.startMinutes || b.endMinutes - a.endMinutes);
  const laneEnds: number[] = [];
  const lanes: TimedLaneItem<Item>[] = [];
  for (const item of sorted) {
    const displayEnd = Math.max(item.endMinutes, item.startMinutes + minimumDisplayMinutes);
    let lane = laneEnds.findIndex((end) => end <= item.startMinutes);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(displayEnd);
    } else {
      laneEnds[lane] = displayEnd;
    }
    lanes.push({ item, lane });
  }
  return { lanes, laneCount: laneEnds.length };
}

/**
 * The day view passes the selected date as device-local midnight. Its axis
 * shows Berlin wall minutes, so both occurrences of an autumn hour coincide.
 * Outside the day, labels continue by elapsed time from the nearer boundary.
 */
export function wallMinutesFrom(dayStart: Date, instantMs: number): number {
  const date = toLocalDateString(dayStart);
  const instant = new Date(instantMs);
  const wall = formatBerlinLocalDateTime(instant);
  const day = wall.slice(0, 10);
  if (day < date) return (instantMs - instantAtMinutes(dayStart, 0)) / 60_000;
  if (day > date) return 1440 + (instantMs - instantAtMinutes(dayStart, 1440)) / 60_000;
  return minutesOfDay(wall.slice(11)) + instant.getUTCSeconds() / 60 + instant.getUTCMilliseconds() / 60_000;
}

/** Resolve a grid position in Berlin, advancing 24:00 to the next date before applying the zone. */
export function instantAtMinutes(dayStart: Date, minutes: number): number {
  const wall = new Date(`${toLocalDateString(dayStart)}T00:00:00Z`);
  wall.setUTCMilliseconds(Math.round(minutes * 60_000));
  const resolved = resolveBerlinWallTime(wall.toISOString().slice(0, 16));
  if (!resolved) throw new Error('invalid_calendar_time');
  return resolved.instant.getTime() + wall.getUTCSeconds() * 1000 + wall.getUTCMilliseconds();
}

/** A position on the Berlin day grid, clipped to its edges. */
export function minutesIntoDay(instant: Date, dayStart: Date): number {
  return Math.max(0, Math.min(24 * 60, wallMinutesFrom(dayStart, instant.getTime())));
}

/** Gaps between consecutive visits of one person, in minutes, when short enough to matter for travel. */
export function travelGaps(
  items: readonly TimedItem[],
  maxMinutes = 120,
): Array<{ startMinutes: number; endMinutes: number }> {
  const sorted = [...items].sort((a, b) => a.startMinutes - b.startMinutes);
  const gaps: Array<{ startMinutes: number; endMinutes: number }> = [];
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const current = sorted[index];
    if (!previous || !current) continue;
    const gap = current.startMinutes - previous.endMinutes;
    if (gap > 0 && gap <= maxMinutes)
      gaps.push({ startMinutes: previous.endMinutes, endMinutes: current.startMinutes });
  }
  return gaps;
}

export type EntryTimestampUpdate = { entryId: string; newUserId: string; newTimestamp: string };

/** Every source entry of a block shifted by the same delta, optionally onto another person. */
export function shiftedBlockUpdates(
  sourceEntries: readonly TimeEntry[],
  deltaMs: number,
  newUserId: string,
): EntryTimestampUpdate[] {
  return sourceEntries.map((entry) => ({
    entryId: entry.id,
    newUserId,
    newTimestamp: new Date(new Date(entry.timestamp).getTime() + deltaMs).toISOString(),
  }));
}

/**
 * A resized block changes its clock-in or clock-out; a trailing break that
 * starts at the old end moves with the end, so the recorded break keeps its
 * length instead of swallowing the added work. A break that starts at the
 * instant of the entry before it, as one from midnight on does, has no work
 * before it: it stays and grows.
 */
export function resizedBlockUpdates(input: {
  sourceEntries: readonly TimeEntry[];
  clockInId: string;
  clockOutId: string | null;
  edge: 'start' | 'end';
  newTimestamp: string;
  userId: string;
}): EntryTimestampUpdate[] {
  const { sourceEntries, clockInId, clockOutId, edge, newTimestamp, userId } = input;
  if (edge === 'start') return [{ entryId: clockInId, newUserId: userId, newTimestamp }];
  if (!clockOutId) return [];
  const clockOut = sourceEntries.find((entry) => entry.id === clockOutId);
  const updates: EntryTimestampUpdate[] = [{ entryId: clockOutId, newUserId: userId, newTimestamp }];
  const breakIndex = sourceEntries.findLastIndex((entry) => entry.entryType === 'break_start');
  const [lead, trailingBreak] = [sourceEntries[breakIndex - 1], sourceEntries[breakIndex]];
  if (
    clockOut &&
    trailingBreak &&
    (!lead || new Date(lead.timestamp).getTime() < new Date(trailingBreak.timestamp).getTime()) &&
    new Date(trailingBreak.timestamp).getTime() >= new Date(clockOut.timestamp).getTime() - 60_000
  ) {
    const deltaMs = new Date(newTimestamp).getTime() - new Date(clockOut.timestamp).getTime();
    updates.push({
      entryId: trailingBreak.id,
      newUserId: userId,
      newTimestamp: new Date(new Date(trailingBreak.timestamp).getTime() + deltaMs).toISOString(),
    });
  }
  return updates;
}

/** Minutes of the day of a visit's planned time; untimed visits sit at midnight. */
export function jobStartMinutes(job: Pick<CalendarJob, 'plannedTime'>): number {
  if (!job.plannedTime) return 0;
  const [hours = 0, minutes = 0] = job.plannedTime.split(':').map(Number);
  return hours * 60 + minutes;
}
