import { afterAll, beforeAll, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MonthCellEntry } from '@/components/kalender/month-view/month-cell-entry';
import { monthCellItemsByDate } from '@/lib/calendar/month-cell-items';
import { calculateCalendarWorkBlocks } from '@/lib/time-tracking/calendar-blocks';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { TimeEntry, TimeEntryType } from '@/lib/time-tracking/types';

// docs/features/time-tracking.md, "Calendar edits": the block's line in the month view names its working
// time. On the days the clocks change that is the time that passed, not the distance of the two times.

// Restore the zone itself: deleting TZ would leave the last zone in force for the later test files.
const zoneBefore = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
beforeAll(() => {
  process.env.TZ = 'Europe/Berlin';
});
afterAll(() => {
  process.env.TZ = zoneBefore;
});

type Recorded = readonly (readonly [entryType: TimeEntryType, timestamp: string])[];

/** What the month's cell says of the person's only block on this day. */
function monthLine(dateIso: string, recorded: Recorded, now = '2026-12-01T12:00:00.000Z') {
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
  const { itemsByDate } = monthCellItemsByDate({
    jobs: [],
    blocksByUser: new Map([['user', calculateCalendarWorkBlocks(entries)]]),
    nameByUser: new Map([['user', 'Jana Beispiel']]),
    nowTick: Date.parse(now),
    range: { from: dateIso, to: dateIso },
  });
  const [item] = itemsByDate.get(dateIso) ?? [];
  if (!item) throw new Error('The day lists its block.');
  const markup = renderToStaticMarkup(
    createElement(MonthCellEntry, {
      item,
      full: false,
      draggable: false,
      canManage: false,
      isAdminOrManager: true,
      nowTick: Date.parse(now),
      organizationSettings: { ...getDefaultTimeTrackingSettings('org'), breakMode: 'manual' },
      actions: {
        isManager: false,
        onOpenCard: () => {},
        onAddEntry: () => {},
        onPark: () => {},
        closedPeriods: [],
        approvalHolder: null,
      },
      startDrag: () => {},
      onSessionClick: () => {},
    }),
  );
  return {
    label: markup.match(/aria-label="([^"]*)"/)?.[1],
    text: markup.replaceAll(/<[^>]*>/g, ''),
  };
}

test.each([
  ['2026-03-29', '2026-03-29T00:00:00.000Z', '2026-03-29T02:00:00.000Z', '2 Std.'],
  ['2026-10-25', '2026-10-24T23:00:00.000Z', '2026-10-25T03:00:00.000Z', '4 Std.'],
])('work from 01:00 to 04:00 on %s counts the hours that passed', (date, start, end, workTime) => {
  const line = monthLine(date, [
    ['clock_in', start],
    ['clock_out', end],
  ]);
  expect(line).toEqual({
    label: `Jana Beispiel 01:00–04:00, ${workTime}`,
    text: `Jana Beispiel 01:00–04:00 · ${workTime}`,
  });
});

test('a break over the clock change takes the time that passed out of the block', () => {
  // 00:00 to 05:00 is six hours long, the break from 01:30 to 03:00 two and a half.
  const line = monthLine('2026-10-25', [
    ['clock_in', '2026-10-24T22:00:00.000Z'],
    ['break_start', '2026-10-24T23:30:00.000Z'],
    ['break_end', '2026-10-25T02:00:00.000Z'],
    ['clock_out', '2026-10-25T04:00:00.000Z'],
  ]);
  expect(line.label).toBe('Jana Beispiel 00:00–05:00, 3 Std. 30 Min.');
});
