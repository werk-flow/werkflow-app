import { afterEach, describe, expect, test } from 'bun:test';
import { applyMonthDrop } from '@/components/kalender/month-view/month-surface-drop';
import { monthTargetVerdict } from '@/components/kalender/month-view/month-surface-rules';
import { formatBerlinLocalDateTime, parseBerlinDateTimeInput } from '@werkflow/domain/berlin';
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

/** Drags the block of these instants onto a day of the month: what the check says, and what the drop proposes. */
function drag(
  instants: readonly string[],
  sourceDate: string,
  date: string,
  otherBlocks: Array<{ id: string; startMs: number; endMs: number }> = [],
) {
  const types = instants.length === 2 ? TYPES[2] : TYPES[4];
  const sourceEntries = types.map((type, index) => entry(`${index}`, type, instants[index] ?? ''));
  const payload = {
    kind: 'timeBlock' as const,
    session: {
      clockIn: sourceEntries[0] ?? null,
      clockOut: sourceEntries.at(-1) ?? null,
      durationMinutes: null,
      jobId: null,
      isOrphan: false,
      calendarBlockId: 'block',
      sourceEntries,
    },
    sourceUserId: 'user',
    sourceDate,
    durationMinutes: 0,
  };
  const target = { kind: 'cell' as const, employeeRecordId: null, userId: 'user', date };
  const proposed: string[] = [];
  const verdict = monthTargetVerdict(
    {
      blocksByUserDate: new Map([[`user:${date}`, otherBlocks]]),
      closedPeriods: [],
      nowMs: () => NOW_MS,
      parkingContexts: null,
    },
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
  return { allowed: verdict.ok, proposed };
}

// Restore the zone itself: deleting TZ would leave the last zone in force for the later test files.
const zoneBefore = process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
afterEach(() => {
  process.env.TZ = zoneBefore;
});

describe.each(['Europe/Berlin', 'America/New_York'])(
  'a block dragged in the month view on a device in %s',
  (zone) => {
    test.each([
      ['into the spring change', '2026-03-28', '2026-03-29', '2026-03-30'],
      ['back over the spring change', '2026-03-30', '2026-03-29', '2026-03-30'],
      ['back out of the spring change', '2026-03-29', '2026-03-28', '2026-03-29'],
      ['into the autumn change', '2026-10-24', '2026-10-25', '2026-10-26'],
      ['back out of the autumn change', '2026-10-25', '2026-10-24', '2026-10-25'],
      ['between days without a change', '2026-09-08', '2026-09-11', '2026-09-12'],
    ])('keeps its Berlin times %s', (_name, from, to, dayAfterTarget) => {
      process.env.TZ = zone;
      const dayAfterSource = new Date(Date.parse(`${from}T12:00:00Z`) + 86_400_000)
        .toISOString()
        .slice(0, 10);
      for (const times of [
        ['T14:00', 'T15:00'],
        ['T07:00', 'T09:15', 'T09:45', 'T16:30'],
        ['T01:00', 'T04:00'],
        ['T20:00', 'T24:00'],
      ]) {
        const on = (day: string, nextDay: string) =>
          times.map((time) => (time === 'T24:00' ? `${nextDay}T00:00` : `${day}${time}`));
        const { allowed, proposed } = drag(recordedAt(on(from, dayAfterSource)), from, to);
        expect({ allowed, proposed: proposed.map(formatBerlinLocalDateTime) }).toEqual({
          allowed: true,
          proposed: on(to, dayAfterTarget),
        });
      }
    });
  },
);

test('a time in the hour the clocks skip goes forward by it, and one that exists twice keeps its UTC offset', () => {
  expect(drag(recordedAt(['2026-03-28T01:00', '2026-03-28T02:20']), '2026-03-28', '2026-03-29')).toEqual({
    allowed: true,
    proposed: ['2026-03-29T00:00:00.000Z', '2026-03-29T01:20:00.000Z'],
  });
  expect(
    drag(recordedAt(['2026-10-24T01:00', '2026-10-24T02:20']), '2026-10-24', '2026-10-25').proposed,
  ).toEqual(['2026-10-24T23:00:00.000Z', '2026-10-25T00:20:00.000Z']);
  expect(
    drag(recordedAt(['2026-10-26T01:00', '2026-10-26T02:20']), '2026-10-26', '2026-10-25').proposed,
  ).toEqual(['2026-10-24T23:00:00.000Z', '2026-10-25T01:20:00.000Z']);
});

test.each([
  ['the whole block', ['2026-03-28T02:00', '2026-03-28T03:00']],
  ['a block that would end before it starts', ['2026-03-28T02:30', '2026-03-28T03:15']],
  ['its break', ['2026-03-28T01:00', '2026-03-28T02:15', '2026-03-28T03:15', '2026-03-28T06:00']],
])('a drop is refused when the skipped hour takes %s', (_name, times) => {
  expect(drag(recordedAt(times), '2026-03-28', '2026-03-29').allowed).toBe(false);
  expect(drag(recordedAt(times), '2026-03-28', '2026-03-27').allowed).toBe(true);
});

test('a drop is refused when a block recorded over the repeated hour would turn round on a day without it', () => {
  // 02:40 before the clocks go back, to 02:10 after it: 30 minutes.
  const block = ['2026-10-25T00:40:00.000Z', '2026-10-25T01:10:00.000Z'];
  expect(drag(block, '2026-10-25', '2026-10-24').allowed).toBe(false);
});

test('a break that ends with the shift, without work after it, moves with its block', () => {
  const times = ['T18:00', 'T19:30', 'T20:00', 'T20:00'];
  const { allowed, proposed } = drag(
    recordedAt(times.map((time) => `2026-03-28${time}`)),
    '2026-03-28',
    '2026-03-29',
  );
  expect({ allowed, proposed: proposed.map(formatBerlinLocalDateTime) }).toEqual({
    allowed: true,
    proposed: times.map((time) => `2026-03-29${time}`),
  });
});

test('the check while dragging compares the times the drop proposes with the other blocks of the day', () => {
  const beside = (start: string, end: string) => {
    const [startMs = 0, endMs = 0] = recordedAt([start, end]).map((instant) => Date.parse(instant));
    return [{ id: 'other', startMs, endMs }];
  };
  const block = recordedAt(['2026-03-28T14:00', '2026-03-28T15:00']);
  const allowedBeside = (start: string, end: string) =>
    drag(block, '2026-03-28', '2026-03-29', beside(start, end)).allowed;
  expect(allowedBeside('2026-03-29T15:00', '2026-03-29T16:00')).toBe(true);
  expect(allowedBeside('2026-03-29T13:00', '2026-03-29T14:30')).toBe(false);
});
