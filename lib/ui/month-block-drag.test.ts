import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { applyMonthDrop } from '@/components/kalender/month-view/month-surface-drop';
import { monthTargetVerdict } from '@/components/kalender/month-view/month-surface-rules';
import { monthCellItemsByDate } from '@/lib/calendar/month-cell-items';
import { monthGridRange, monthWeeks } from '@/lib/calendar/month-layout';
import { createSessionFromCalendarBlock, type CalendarWorkBlock } from '@/lib/time-tracking/calendar-blocks';
import type { ClosedTimePeriod } from '@/lib/time-tracking/closed-period-dates';
import {
  addLocalDays,
  formatBerlinLocalDate,
  formatBerlinLocalDateTime,
  parseBerlinDateTimeInput,
} from '@werkflow/domain/berlin';
import type { TimeEntry, TimeEntryType } from '@/lib/time-tracking/types';

// docs/features/time-tracking.md, "Calendar edits": a recorded block dragged to another day in the month
// view keeps its Berlin times, and the check while dragging judges the times the drop proposes.

const NOW_MS = Date.parse('2026-12-01T12:00:00.000Z');
const TYPES = {
  2: ['clock_in', 'clock_out'],
  4: ['clock_in', 'break_start', 'break_end', 'clock_out'],
} as const satisfies Record<number, readonly TimeEntryType[]>;

function entry(id: string, entryType: TimeEntryType, timestamp: string): TimeEntry {
  return {
    id,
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
  };
}

/** The recorded instants of a block, named by their Berlin times; a time that exists twice is the later one. */
function recordedAt(times: readonly string[]): string[] {
  return times.map((time) => parseBerlinDateTimeInput(time)?.toISOString() ?? `no time: ${time}`);
}

function blockOf(id: string, instants: readonly string[]): CalendarWorkBlock {
  const types = instants.length === 2 ? TYPES[2] : TYPES[4];
  const sourceEntries = types.map((type, index) => entry(`${id}-${index}`, type, instants[index] ?? ''));
  const [startEntry, endEntry] = [sourceEntries[0], sourceEntries.at(-1)];
  if (!startEntry || !endEntry) throw new Error('A block has a start and an end.');
  return {
    id,
    userId: 'user',
    organizationId: 'org',
    jobId: null,
    start: startEntry.timestamp,
    end: endEntry.timestamp,
    startEntry,
    endEntry,
    segments: [],
    sourceEntries,
    isOpen: false,
    isOnBreak: false,
    isComposite: false,
    isPending: false,
  };
}

/**
 * Drags the block of these instants from its cell onto a day of the grid that its month shows, beside the
 * person's other blocks:
 * the cell it lies in, what the check says, and the Berlin times the drop proposes.
 */
function drag(
  instants: readonly string[],
  date: string,
  { others = [], closedPeriods = [] }: { others?: string[][]; closedPeriods?: ClosedTimePeriod[] } = {},
) {
  const blocks = [
    blockOf('block', instants),
    ...others.map((other, index) => blockOf(`other-${index}`, other)),
  ];
  const month = formatBerlinLocalDate(instants[0] ?? '');
  const { itemsByDate, blocksByUserDate } = monthCellItemsByDate({
    jobs: [],
    blocksByUser: new Map([['user', blocks]]),
    nameByUser: new Map(),
    nowTick: NOW_MS,
    range: monthGridRange(monthWeeks(month, month)),
  });
  const item = [...itemsByDate.values()].flat().find(({ key }) => key === 'block');
  if (item?.kind !== 'block') throw new Error('The month lists the block.');
  const payload = {
    kind: 'timeBlock' as const,
    session: createSessionFromCalendarBlock(item.block, new Date(NOW_MS)),
    sourceUserId: item.userId,
    sourceDate: item.dateIso,
    durationMinutes: item.endMinutes - item.startMinutes,
  };
  const target = { kind: 'cell' as const, employeeRecordId: null, userId: 'user', date };
  const proposed: string[] = [];
  const verdict = monthTargetVerdict(
    { blocksByUserDate, closedPeriods, nowMs: () => NOW_MS, parkingContexts: null },
    target,
    payload,
  );
  const unexpected = () => Promise.reject(new Error('A recorded block is no visit.'));
  applyMonthDrop(
    {
      mutations: {
        moveJob: unexpected,
        unparkJob: unexpected,
        moveTimeBlock: ({ updates }) => {
          proposed.push(...updates.map(({ newTimestamp }) => newTimestamp));
        },
      },
      parkingContexts: null,
      onPark: () => undefined,
      onParkedContextMissing: () => undefined,
    },
    target,
    payload,
  );
  return { cell: item.dateIso, allowed: verdict.ok, proposed };
}

// Restore the zone itself: deleting TZ would leave the last zone in force for the later test files.
const zoneBefore = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
beforeEach(() => {
  process.env.TZ = 'Europe/Berlin';
});
afterEach(() => {
  process.env.TZ = zoneBefore;
});

describe.each(['Europe/Berlin', 'America/New_York', 'Asia/Tokyo'])(
  'a block dragged in the month view on a device in %s',
  (zone) => {
    test.each([
      ['into the spring change', '2026-03-27', '2026-03-29'],
      ['back over the spring change', '2026-03-31', '2026-03-29'],
      ['back out of the spring change', '2026-03-29', '2026-03-27'],
      ['into the autumn change', '2026-10-23', '2026-10-25'],
      ['back out of the autumn change', '2026-10-25', '2026-10-23'],
      ['between days without a change', '2026-09-08', '2026-09-11'],
    ])('keeps its Berlin times %s', (_name, from, to) => {
      process.env.TZ = zone;
      for (const times of [
        ['T14:00', 'T15:00'],
        ['T07:00', 'T09:15', 'T09:45', 'T16:30'],
        ['T01:00', 'T04:00'],
        ['T20:00', 'T24:00'],
      ]) {
        const on = (day: string) =>
          times.map((time) => (time === 'T24:00' ? `${addLocalDays(day, 1)}T00:00` : `${day}${time}`));
        const { allowed, proposed } = drag(recordedAt(on(from)), to);
        expect({ allowed, proposed: proposed.map(formatBerlinLocalDateTime) }).toEqual({
          allowed: true,
          proposed: on(to),
        });
      }
    });
  },
);

describe('a block whose device date differs from its Berlin date', () => {
  const NOVEMBER = { startDate: '2026-11-01', endDate: '2026-11-30' };
  const MARCH = { startDate: '2026-03-01', endDate: '2026-03-31' };

  test.each([
    {
      zone: 'America/New_York',
      recorded: ['2026-10-24T00:10', '2026-10-24T00:40'],
      cell: '2026-10-24',
      closed: NOVEMBER,
      lastOpenDay: '2026-10-31',
      closedDay: '2026-11-01',
      proposed: ['2026-10-31T00:10', '2026-10-31T00:40'],
    },
    {
      zone: 'Asia/Tokyo',
      recorded: ['2026-04-02T20:10', '2026-04-02T20:40'],
      cell: '2026-04-02',
      closed: MARCH,
      lastOpenDay: '2026-04-01',
      closedDay: '2026-03-31',
      proposed: ['2026-04-01T20:10', '2026-04-01T20:40'],
    },
  ])('goes to the Berlin date it is dropped on, beside a closed month: $zone', (row) => {
    process.env.TZ = row.zone;
    const block = recordedAt(row.recorded);
    const closedPeriods = [row.closed];
    const open = drag(block, row.lastOpenDay, { closedPeriods });
    expect({ ...open, proposed: open.proposed.map(formatBerlinLocalDateTime) }).toEqual({
      cell: row.cell,
      allowed: true,
      proposed: [...row.proposed],
    });
    expect(drag(block, row.closedDay, { closedPeriods }).allowed).toBe(false);
  });

  test('a drop on the Berlin date does nothing and a drop on the adjacent day moves the block', () => {
    process.env.TZ = 'America/New_York';
    const block = recordedAt(['2026-10-24T00:10', '2026-10-24T00:40']);
    expect(drag(block, '2026-10-24')).toEqual({ cell: '2026-10-24', allowed: true, proposed: [] });
    expect(drag(block, '2026-10-23')).toEqual({
      cell: '2026-10-24',
      allowed: true,
      proposed: recordedAt(['2026-10-23T00:10', '2026-10-23T00:40']),
    });
  });

  test.each([
    ['America/New_York', '2026-03-27T05:10', '2026-03-27T05:40', '2026-03-29', 'T05:20', 'T05:50', 'T05:40'],
    ['Asia/Tokyo', '2026-03-27T17:10', '2026-03-27T17:40', '2026-03-30', 'T17:20', 'T17:50', 'T17:40'],
    // The first and last cells of the October grid.
    ['America/New_York', '2026-10-29T05:10', '2026-10-29T05:40', '2026-09-28', 'T05:10', 'T05:50', 'T05:40'],
    ['Asia/Tokyo', '2026-10-24T16:10', '2026-10-24T16:40', '2026-11-01', 'T16:10', 'T16:50', 'T16:40'],
  ])(
    'keeps clear of a block on the target Berlin date: %s, from %s',
    (zone, start, end, to, from, until, free) => {
      process.env.TZ = zone;
      const beside = (otherStart: string) =>
        drag(recordedAt([start, end]), to, { others: [recordedAt([`${to}${otherStart}`, `${to}${until}`])] });
      expect(beside(from).allowed).toBe(false);
      expect(beside(free).allowed).toBe(true);
    },
  );
});

test('a time in the hour the clocks skip goes forward by it, and one that exists twice keeps its UTC offset', () => {
  expect(drag(recordedAt(['2026-03-28T01:00', '2026-03-28T02:20']), '2026-03-29')).toEqual({
    cell: '2026-03-28',
    allowed: true,
    proposed: ['2026-03-29T00:00:00.000Z', '2026-03-29T01:20:00.000Z'],
  });
  expect(drag(recordedAt(['2026-10-24T01:00', '2026-10-24T02:20']), '2026-10-25').proposed).toEqual([
    '2026-10-24T23:00:00.000Z',
    '2026-10-25T00:20:00.000Z',
  ]);
  expect(drag(recordedAt(['2026-10-26T01:00', '2026-10-26T02:20']), '2026-10-25').proposed).toEqual([
    '2026-10-24T23:00:00.000Z',
    '2026-10-25T01:20:00.000Z',
  ]);
});

test.each([
  ['the whole block', ['2026-03-28T02:00', '2026-03-28T03:00']],
  ['a block that would end before it starts', ['2026-03-28T02:30', '2026-03-28T03:15']],
  ['its break', ['2026-03-28T01:00', '2026-03-28T02:15', '2026-03-28T03:15', '2026-03-28T06:00']],
])('a drop is refused when the skipped hour takes %s', (_name, times) => {
  expect(drag(recordedAt(times), '2026-03-29').allowed).toBe(false);
  expect(drag(recordedAt(times), '2026-03-27').allowed).toBe(true);
});

test('a drop is refused when a block recorded over the repeated hour would turn round on a day without it', () => {
  // 02:40 before the clocks go back, to 02:10 after it: 30 minutes.
  expect(drag(['2026-10-25T00:40:00.000Z', '2026-10-25T01:10:00.000Z'], '2026-10-24').allowed).toBe(false);
});

test('a break that ends with the shift, without work after it, moves with its block', () => {
  const on = (day: string) => ['T18:00', 'T19:30', 'T20:00', 'T20:00'].map((time) => `${day}${time}`);
  const { allowed, proposed } = drag(recordedAt(on('2026-03-28')), '2026-03-29');
  expect({ allowed, proposed: proposed.map(formatBerlinLocalDateTime) }).toEqual({
    allowed: true,
    proposed: on('2026-03-29'),
  });
});

test('a block belongs to its Berlin start day and must clear both sides of midnight', () => {
  process.env.TZ = 'Asia/Tokyo';
  const night = recordedAt(['2026-10-05T23:30', '2026-10-06T00:30']);
  const morning = recordedAt(['2026-10-08T00:15', '2026-10-08T01:00']);
  const next = drag(night, '2026-10-07', { others: [morning] });
  expect(next.cell).toBe('2026-10-05');
  expect(next.allowed).toBe(false);
  expect(drag(morning, '2026-10-06', { others: [night] }).allowed).toBe(false);
  const adjacent = recordedAt(['2026-10-08T00:30', '2026-10-08T01:00']);
  expect(drag(night, '2026-10-07', { others: [adjacent] }).allowed).toBe(true);
});

test('the check while dragging compares the times the drop proposes with the other blocks of the day', () => {
  const allowedBeside = (start: string, end: string) =>
    drag(recordedAt(['2026-03-28T14:00', '2026-03-28T15:00']), '2026-03-29', {
      others: [recordedAt([start, end])],
    }).allowed;
  expect(allowedBeside('2026-03-29T15:00', '2026-03-29T16:00')).toBe(true);
  expect(allowedBeside('2026-03-29T13:00', '2026-03-29T14:30')).toBe(false);
});
