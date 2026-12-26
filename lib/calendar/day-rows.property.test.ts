import { afterAll, beforeAll, expect, setSystemTime, test } from 'bun:test';
import fc from 'fast-check';
import { addLocalDays } from '@werkflow/domain/berlin';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import { liveDayArbitrary } from '@/lib/testing/live-day-arbitraries';
import { projectedTransitionEntries } from '@/lib/time-tracking/canonical-entries';
import { calculateCalendarWorkBlocks } from '@/lib/time-tracking/calendar-blocks';
import type { TimeSegmentFact } from '@/lib/time-tracking/segments';
import {
  getDefaultTimeTrackingSettings,
  type OrganizationTimeTrackingSettings,
} from '@/lib/time-tracking/settings';
import { automaticBreakRuleArbitrary } from '@/lib/testing/break-rule-arbitraries';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { buildWeeklyTimeData, getWeekBounds } from '@/lib/time-tracking/weekly';
import { isInEntryWindow, windowReadEnd } from '@/lib/time-tracking/work-sessions';
import { getBerlinDayFetchRange } from './business-range';
import { deriveDayRows } from './day-rows';

// Property test (docs/technical/testing.md, "Property tests"). docs/features/calendar-and-resource-planning.md,
// "Actual time": the day view shows the time every other reader counts, so live time over midnight, or up
// to it, has the week's minutes on each day it touches.

/** After every drawn date, so all of the time is finished. */
const NOW = new Date('2100-06-01T12:00:00.000Z');

// The day view runs in the browser's zone; the test pins the German user's.
const hostZone = process.env.TZ;
beforeAll(() => {
  setSystemTime(NOW);
  process.env.TZ = 'Europe/Berlin';
});
afterAll(() => {
  setSystemTime();
  if (hostZone === undefined) delete process.env.TZ;
  else process.env.TZ = hostZone;
});

const MINUTE_MS = 60_000;
const MANUAL = { ...getDefaultTimeTrackingSettings('org'), breakMode: 'manual' as const };

/** What the window's read gives of the segments: up to the events that close its last day. */
function readWindow(segments: readonly TimeSegmentFact[], start: Date, end: Date): TimeEntry[] {
  const rows = segments.map((segment) => ({
    row: { created_at: segment.startedAt, updated_at: segment.startedAt },
    segment,
  }));
  const people = new Map(segments.map((segment) => [segment.employeeRecordId, 'user']));
  const window = { from: start, to: new Date(windowReadEnd(end.getTime())), now: NOW };
  return projectedTransitionEntries(rows, people, window).filter((entry) =>
    isInEntryWindow(entry, { fromMs: start.getTime(), toMs: end.getTime() }),
  );
}

type Minutes = { work: number; break: number };
type Settings = OrganizationTimeTrackingSettings;

/** The person's minutes in the day view, read with the window the day view loads. */
function dayViewMinutes(segments: readonly TimeSegmentFact[], dateIso: string, settings: Settings): Minutes {
  const { start, end } = getBerlinDayFetchRange(dateIso);
  const [row] = deriveDayRows({
    boardRows: [],
    days: new Map(),
    members: [{ userId: 'user', name: 'Person', role: 'employee' }],
    jobs: [],
    entries: readWindow(segments, start, end),
    dateIso,
    dayStart: new Date(berlinMidnightMs(dateIso)),
    now: NOW,
    organizationSettings: settings,
    hourWidth: 80,
    isManager: false,
    people: new Map(),
  });
  const shown = (row?.items ?? []).flatMap((item) => (item.kind === 'block' ? item.block.segments : []));
  const minutes = (type: 'work' | 'break') =>
    shown
      .filter((segment) => segment.type === type)
      .reduce(
        (sum, { start: from, end: to }) =>
          sum + (to === null ? Number.NaN : (Date.parse(to) - Date.parse(from)) / MINUTE_MS),
        0,
      );
  // A block that ends the day ends at its last millisecond.
  return { work: Math.round(minutes('work')), break: Math.round(minutes('break')) };
}

function weekMinutes(segments: readonly TimeSegmentFact[], dateIso: string, settings: Settings): Minutes {
  const { monday, sunday } = getWeekBounds(new Date(berlinMidnightMs(dateIso)));
  const day = buildWeeklyTimeData(readWindow(segments, monday, sunday), monday, settings).find(
    (point) => point.date === dateIso,
  );
  if (!day) throw new Error('the week holds the day');
  return { work: day.totalMinutes - day.breakMinutes, break: day.breakMinutes };
}

/** A finished live session that starts on one day and ends on it, at its midnight or on the next day. */
const nightArbitrary = fc
  .tuple(
    berlinDateArbitrary,
    liveDayArbitrary,
    fc.oneof(fc.constant('ends at midnight' as const), fc.integer({ min: 1, max: 900 })),
  )
  .map(([date, day, before]) => {
    const minutesBefore = before === 'ends at midnight' ? day.presenceMinutes : before;
    const start = berlinMidnightMs(addLocalDays(date, 1)) - minutesBefore * MINUTE_MS;
    const shift = start - Date.parse(day.segments[0]?.startedAt ?? '');
    const moved = (instant: string) => new Date(Date.parse(instant) + shift).toISOString();
    return {
      dates: [date, addLocalDays(date, 1)],
      segments: day.segments.map((segment) => ({
        ...segment,
        startedAt: moved(segment.startedAt),
        endedAt: moved(segment.endedAt ?? new Date(day.nowMs).toISOString()),
      })),
    };
  });

test('the day view shows the week’s minutes on both days of live time around midnight', () => {
  fc.assert(
    fc.property(nightArbitrary, automaticBreakRuleArbitrary, ({ dates, segments }, rule) => {
      const presence = ({ work, break: rest }: Minutes) => work + rest;
      for (const date of dates) {
        expect({ date, ...dayViewMinutes(segments, date, MANUAL) }).toEqual({
          date,
          ...weekMinutes(segments, date, MANUAL),
        });
        const automatic = { ...MANUAL, ...rule };
        expect(presence(dayViewMinutes(segments, date, automatic))).toBe(
          presence(weekMinutes(segments, date, automatic)),
        );
      }
    }),
  );
});

test('each entry of finished live time around midnight is in one block, which it marks while it waits', () => {
  fc.assert(
    fc.property(nightArbitrary, fc.nat(), ({ segments }, pick) => {
      const entries = readWindow(segments, new Date(0), NOW);
      const pendingId = entries[pick % entries.length]?.id;
      const blocks = calculateCalendarWorkBlocks(
        entries.map((entry) => (entry.id === pendingId ? { ...entry, status: 'pending' } : entry)),
      );
      expect(blocks.flatMap((block) => block.sourceEntries.map(({ id }) => id))).toEqual(
        entries.map(({ id }) => id),
      );
      expect(blocks.filter((block) => block.isPending)).toEqual(
        blocks.filter((block) => block.sourceEntries.some(({ id }) => id === pendingId)),
      );
    }),
  );
});
