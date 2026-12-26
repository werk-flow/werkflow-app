import { afterAll, beforeAll, expect, setSystemTime, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TimeBlock } from '@/components/kalender/day-view/time-block';
import { deriveDayRows } from '@/lib/calendar/day-rows';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { TimeEntry, TimeEntryType } from '@/lib/time-tracking/types';

// docs/features/calendar-and-resource-planning.md, "Actual time": on the days the clocks change, the day
// view's label counts the minutes that passed, as the week does, and draws the block at its wall times.

const HOUR_WIDTH = 100;

// The day view runs in the browser's zone; the test pins the German user's.
const zoneBefore = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
beforeAll(() => {
  process.env.TZ = 'Europe/Berlin';
});
afterAll(() => {
  setSystemTime();
  process.env.TZ = zoneBefore;
});

type Recorded = readonly (readonly [entryType: TimeEntryType, timestamp: string])[];

/** The label and the box of a person's only block on this day. */
function drawn(dateIso: string, recorded: Recorded, now: string) {
  setSystemTime(new Date(now));
  const entries = recorded.map(
    ([entryType, timestamp], index): TimeEntry => ({
      id: `${index}`,
      userId: 'user',
      organizationId: 'org',
      entryType,
      timestamp,
      isManual: false,
      jobId: null,
      status: 'approved',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
  );
  const [row] = deriveDayRows({
    boardRows: [],
    days: new Map(),
    members: [{ userId: 'user', name: 'Jana Beispiel', role: 'employee' }],
    jobs: [],
    entries,
    dateIso,
    dayStart: new Date(`${dateIso}T00:00:00`),
    now: new Date(now),
    organizationSettings: { ...getDefaultTimeTrackingSettings('org'), breakMode: 'manual' },
    hourWidth: HOUR_WIDTH,
    isManager: false,
    people: new Map(),
  });
  const [item] = row?.items ?? [];
  if (item?.kind !== 'block') throw new Error('The day shows its block.');
  const markup = renderToStaticMarkup(
    createElement(TimeBlock, {
      block: item.block,
      segments: item.segments,
      startMinutes: item.startMinutes,
      endMinutes: item.endMinutes,
      hourWidth: HOUR_WIDTH,
      laneTop: '0',
      laneHeight: '40px',
      changeRequestMap: {},
      showName: null,
      canManage: false,
      onOpen: () => {},
      onPointerDownMove: () => {},
      onPointerDownEdge: () => {},
    }),
  );
  return {
    label: markup.match(/aria-label="([^"]*)"/)?.[1],
    figure: markup.match(/opacity-80">([^<]*)</)?.[1],
    box: markup.match(/style="(left:[^;]*;width:[^;]*);/)?.[1],
  };
}

const AFTERWARDS = '2026-12-01T12:00:00.000Z';

test.each([
  ['2026-03-29', '2026-03-29T00:00:00.000Z', '2026-03-29T02:00:00.000Z', '2 Std.'],
  ['2026-10-25', '2026-10-24T23:00:00.000Z', '2026-10-25T03:00:00.000Z', '4 Std.'],
])('work from 01:00 to 04:00 on %s counts the hours that passed', (date, start, end, figure) => {
  const block: Recorded = [
    ['clock_in', start],
    ['clock_out', end],
  ];
  expect(drawn(date, block, AFTERWARDS)).toEqual({
    label: `Arbeitszeit 01:00 bis 04:00, Arbeit, ${figure}`,
    figure,
    box: 'left:100px;width:300px',
  });
});

test('parts with seconds on an ordinary day add up before the figure is rounded', () => {
  // 60 min, 68 min 5 s and 60 min 25 s of work: 188.5 minutes.
  const block: Recorded = [
    ['clock_in', '2026-09-08T06:00:00.000Z'],
    ['break_start', '2026-09-08T07:00:00.000Z'],
    ['break_end', '2026-09-08T08:00:00.000Z'],
    ['break_start', '2026-09-08T09:08:05.000Z'],
    ['break_end', '2026-09-08T10:00:00.000Z'],
    ['clock_out', '2026-09-08T11:00:25.000Z'],
  ];
  const { label, figure, box } = drawn('2026-09-08', block, AFTERWARDS);
  expect({ label, figure }).toEqual({
    label: 'Arbeitszeit 08:00 bis 13:00, Arbeit, 3 Std. 9 Min., Pause 1 Std. 52 Min.',
    figure: '3 Std. 9 Min.',
  });
  // Five hours and 25 seconds wide.
  expect(box).toStartWith('left:800px;width:500.69');
});

test('a break over the clock change counts the hours that passed, and the work around it as well', () => {
  const block: Recorded = [
    ['clock_in', '2026-10-24T22:00:00.000Z'],
    ['break_start', '2026-10-24T23:30:00.000Z'],
    ['break_end', '2026-10-25T02:00:00.000Z'],
    ['clock_out', '2026-10-25T04:00:00.000Z'],
  ];
  expect(drawn('2026-10-25', block, AFTERWARDS).label).toBe(
    'Arbeitszeit 00:00 bis 05:00, Arbeit, 3 Std. 30 Min., Pause 2 Std. 30 Min.',
  );
});

test('running work over the clock change counts until now', () => {
  const running: Recorded = [['clock_in', '2026-10-24T23:00:00.000Z']];
  expect(drawn('2026-10-25', running, '2026-10-25T03:00:00.000Z').label).toBe(
    'Arbeitszeit 01:00 bis jetzt, Arbeit, 4 Std.',
  );
});
