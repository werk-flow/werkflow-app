import { expect, test } from 'bun:test';
import { applyDayDrop } from '@/components/kalender/day-view/day-surface-drop';
import { dayTargetVerdict } from '@/components/kalender/day-view/day-surface-rules';
import type { DaySurfaceInput } from '@/components/kalender/day-view/use-day-surface';
import { canManageBlock } from '@/lib/calendar/day-row-status';
import { deriveDayRows } from '@/lib/calendar/day-rows';
import { calendarRefusalMessage } from '@/lib/calendar/messages';
import { recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import type { CalendarTimeCorrectionDraft } from '@/lib/time-corrections/calendar-draft';
import { createSessionFromCalendarBlock } from '@/lib/time-tracking/calendar-blocks';
import { isEntryInClosedPeriod } from '@/lib/time-tracking/closed-period-dates';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';

const now = new Date('2026-12-01T12:00:00Z');
const november = [{ startDate: '2026-11-01', endDate: '2026-11-30' }];
const recorded = (start: string, end: string) => [
  recordedEntry(start, 'clock_in', Date.parse(start)),
  recordedEntry(end, 'clock_out', Date.parse(end)),
];
const morning = recorded('2026-10-31T07:00Z', '2026-10-31T08:00Z');

function dayMove(dateIso: string, entries = morning) {
  const dayStart = new Date(dateIso + 'T00:00:00');
  const [row] = deriveDayRows({
    dateIso,
    dayStart,
    entries,
    now,
    boardRows: [],
    days: new Map(),
    jobs: [],
    people: new Map(),
    members: [{ userId: 'person', name: 'Alex', role: 'admin' }],
    isManager: true,
    hourWidth: 60,
    organizationSettings: getDefaultTimeTrackingSettings('org'),
  });
  const item = row?.items[0];
  if (!row || item?.kind !== 'block') throw new Error('Expected the recorded block on its Berlin day.');
  const payload = {
    kind: 'timeBlock' as const,
    sourceDate: dateIso,
    sourceUserId: item.block.userId,
    durationMinutes: item.endMinutes - item.startMinutes,
    session: createSessionFromCalendarBlock(item.block, now),
  };
  const unexpected = (): never => {
    throw new Error('A block move only opens a correction draft.');
  };
  const proposals: CalendarTimeCorrectionDraft[] = [];
  const input: DaySurfaceInput = {
    dayStart,
    dateIso,
    rows: [row.model],
    nowMs: () => now.getTime(),
    rootRef: { current: null },
    highlightRef: { current: null },
    horizontalScroller: unexpected,
    verticalScroller: unexpected,
    hourWidth: 60,
    parkingContexts: null,
    days: new Map(),
    people: new Map(),
    onPark: unexpected,
    onParkedContextMissing: unexpected,
    mutations: {
      moveTimeBlock: (draft) => {
        proposals.push(draft);
      },
      timeCorrectionDraft: null,
      resizeTimeBlock: unexpected,
      closeTimeCorrection: unexpected,
      run: unexpected,
      moveJob: unexpected,
      copyJob: unexpected,
      writeJob: unexpected,
      beginPark: unexpected,
      unparkJob: unexpected,
      undoLast: unexpected,
      refresh: unexpected,
    },
  };
  const target = (minutes: number) => ({
    kind: 'cell' as const,
    employeeRecordId: null,
    userId: 'person',
    date: dateIso,
    minutes,
  });
  return {
    block: item.block,
    proposals,
    preview: (minutes: number) =>
      dayTargetVerdict(input, target(minutes), payload, { copy: false, fine: false }),
    drop: (minutes: number) => applyDayDrop(input, target(minutes), payload),
  };
}

test('the day cannot offer an hour at 23:45 over another block only visible tomorrow', () => {
  const tomorrow = recorded('2026-10-31T23:15Z', '2026-10-31T23:30Z');
  const move = dayMove('2026-10-31', [...morning, ...tomorrow]);
  expect(move.preview(23 * 60 + 45)).toEqual({
    ok: false,
    message: calendarRefusalMessage('outside_day') ?? '',
  });
});

test('a direct drop cannot propose time in the closed month after the visible day', () => {
  const move = dayMove('2026-10-31');
  const viewer = { currentUserRole: 'admin' as const, currentUserId: 'person', approvalHolder: null };
  expect(canManageBlock(move.block, 'admin', { ...viewer, closedPeriods: november })).toBe(true);
  expect(isEntryInClosedPeriod({ entryType: 'clock_out', timestamp: '2026-10-31T23:45Z' }, november)).toBe(
    true,
  );
  move.drop(23 * 60 + 45);
  expect(move.proposals).toEqual([]);
});

test.each([
  ['2026-10-31', '2026-10-31T07:00Z', '2026-10-31T08:00Z', '2026-10-31T23:00:00.000Z'],
  ['2026-03-29', '2026-03-29T00:30Z', '2026-03-29T01:30Z', '2026-03-29T22:00:00.000Z'],
  ['2026-10-25', '2026-10-25T00:30Z', '2026-10-25T01:30Z', '2026-10-25T23:00:00.000Z'],
])('the elapsed hour on %s may end at Berlin midnight but never beyond it', (date, start, end, midnight) => {
  const entries = recorded(start, end);
  const move = dayMove(date, entries);
  expect(move.preview(23 * 60)).toEqual({ ok: true, label: 'Alex, 23:00–24:00' });
  move.drop(23 * 60);
  expect(move.proposals).toEqual([
    {
      sourceEntries: entries,
      updates: [
        {
          entryId: start,
          newUserId: 'person',
          newTimestamp: new Date(Date.parse(midnight) - 3_600_000).toISOString(),
        },
        { entryId: end, newUserId: 'person', newTimestamp: midnight },
      ],
    },
  ]);
  expect(isEntryInClosedPeriod({ entryType: 'clock_out', timestamp: midnight }, november)).toBe(false);
  expect(move.preview(23 * 60 + 5).ok).toBe(false);
  move.drop(23 * 60 + 5);
  expect(move.proposals).toHaveLength(1);
});

test('a same-day overlap is refused but touching the next block is allowed', () => {
  const move = dayMove('2026-10-31', [...morning, ...recorded('2026-10-31T11:00Z', '2026-10-31T12:00Z')]);
  expect(move.preview(11 * 60 + 15).ok).toBe(false);
  move.drop(11 * 60 + 15);
  expect(move.proposals).toEqual([]);
  expect(move.preview(11 * 60)).toEqual({ ok: true, label: 'Alex, 11:00–12:00' });
});

test('a clock-in shared with the following block cannot become a midnight end', () => {
  const move = dayMove('2026-10-31', [
    recordedEntry('first', 'clock_in', Date.parse('2026-10-31T07:00Z')),
    ...recorded('2026-10-31T08:00Z', '2026-10-31T09:00Z'),
  ]);
  expect(move.preview(23 * 60).ok).toBe(false);
  move.drop(23 * 60);
  expect(move.proposals).toEqual([]);
});

test('moving the evening part of a night shift keeps the next day out of the draft', () => {
  const evening = recorded('2026-10-31T22:00Z', '2026-10-31T23:00Z');
  const night = recorded('2026-10-31T23:00:00Z', '2026-11-01T01:00Z');
  const move = dayMove('2026-10-31', [...evening, ...night]);
  expect(move.preview(22 * 60)).toEqual({ ok: true, label: 'Alex, 22:00–23:00' });
  move.drop(22 * 60);
  expect(move.proposals.map((draft) => draft.sourceEntries)).toEqual([evening]);
});

test('an unchanged block and a move into the future open no draft', () => {
  const move = dayMove('2026-12-01', recorded('2026-12-01T08:00Z', '2026-12-01T09:00Z'));
  move.drop(9 * 60);
  expect(move.preview(13 * 60)).toEqual({
    ok: false,
    message: calendarRefusalMessage('future_timestamp') ?? '',
  });
  move.drop(13 * 60);
  expect(move.proposals).toEqual([]);
});
