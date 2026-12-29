// The calendar's day never shows a block or a segment shorter than a minute,
// which it would read as „Arbeit 08:16–08:16“. A block that ends at midnight
// belongs to the day it closes and ends with its recorded entry.
import { describe, expect, test } from 'bun:test';
import { actualMinutesByUserDate } from '@/lib/calendar/board-model';
import {
  calculateCalendarWorkBlocks,
  createSessionFromCalendarBlock,
  getCalendarBlockDisplaySegments,
  shownActivityKind,
  splitIntoBlocks,
} from './calendar-blocks';
import { getAutomaticBreakRanges, getDefaultTimeTrackingSettings } from './settings';
import type { TimeEntry, TimeEntryType } from './types';
import { dayBreakPolicy } from './weekly';

const NOW = new Date('2026-09-18T10:00:00.000Z');

function entry(id: string, entryType: TimeEntryType, timestamp: string): TimeEntry {
  return {
    id,
    userId: '20000000-0000-4000-8000-000000000001',
    organizationId: '10000000-0000-4000-8000-000000000001',
    entryType,
    timestamp,
    isManual: false,
    jobId: '40000000-0000-4000-8000-000000000001',
    status: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

test('a block shorter than a minute is left out; a block of a minute stays', () => {
  const blocks = calculateCalendarWorkBlocks([
    entry('tap-in', 'clock_in', '2026-09-17T06:15:10.000Z'),
    entry('tap-out', 'clock_out', '2026-09-17T06:15:40.000Z'),
    entry('in', 'clock_in', '2026-09-17T06:16:00.000Z'),
    entry('out', 'clock_out', '2026-09-17T06:17:00.000Z'),
  ]);
  expect(blocks.map((block) => block.startEntry.id)).toEqual(['in']);
});

test("a block's segment shorter than a minute is left out of the day", () => {
  const [block] = calculateCalendarWorkBlocks([
    entry('in', 'clock_in', '2026-09-17T06:16:00.000Z'),
    entry('pause', 'break_start', '2026-09-17T06:16:20.000Z'),
    entry('resume', 'break_end', '2026-09-17T06:30:00.000Z'),
    entry('out', 'clock_out', '2026-09-17T08:00:00.000Z'),
  ]);
  if (!block) throw new Error('The day keeps its block.');
  expect(
    getCalendarBlockDisplaySegments(block, NOW).map((segment) => [segment.type, segment.start, segment.end]),
  ).toEqual([
    ['break', '2026-09-17T06:16:20.000Z', '2026-09-17T06:30:00.000Z'],
    ['work', '2026-09-17T06:30:00.000Z', '2026-09-17T08:00:00.000Z'],
  ]);
});

test("the board's actual-time strip leaves out a block shorter than a minute, so it moves by seconds only", () => {
  const totals = actualMinutesByUserDate(
    [
      entry('tap-in', 'clock_in', '2026-09-17T06:15:00.000Z'),
      entry('tap-out', 'clock_out', '2026-09-17T06:15:30.000Z'),
      entry('in', 'clock_in', '2026-09-17T06:16:00.000Z'),
      entry('out', 'clock_out', '2026-09-17T08:16:00.000Z'),
    ],
    NOW,
  );
  expect([...totals.values()]).toEqual([{ minutes: 120, pending: false }]);
});

describe('a block that ends at midnight', () => {
  /** 17 September 2026, 24:00 in Berlin. */
  const MIDNIGHT = '2026-09-17T22:00:00.000Z';
  const evening = [
    entry('in', 'clock_in', '2026-09-17T18:00:00.000Z'),
    entry('out', 'clock_out', MIDNIGHT),
  ] as const;

  test('ends with its recorded clock-out, once, for its whole length', () => {
    expect(
      calculateCalendarWorkBlocks([...evening]).map(({ end, endEntry, sourceEntries }) => ({
        end,
        endId: endEntry?.id,
        sources: sourceEntries.map((source) => source.id),
      })),
    ).toEqual([{ end: MIDNIGHT, endId: 'out', sources: ['in', 'out'] }]);
  });

  test.each([
    ['without a job', null],
    ['on a job, which the live break does not carry', '40000000-0000-4000-8000-000000000001'],
  ])('ends with its clock-out when a break ends there too: %s', (_name, jobId) => {
    const blocks = calculateCalendarWorkBlocks([
      { ...entry('in', 'clock_in', '2026-09-17T18:00:00.000Z'), jobId },
      { ...entry('pause', 'break_start', '2026-09-17T21:30:00.000Z'), jobId: null },
      { ...entry('resume', 'break_end', MIDNIGHT), jobId: null },
      { ...entry('out', 'clock_out', MIDNIGHT), jobId: null },
    ]);
    expect(
      blocks.map(({ endEntry, sourceEntries }) => [endEntry?.id, sourceEntries.map((source) => source.id)]),
    ).toEqual([['out', ['in', 'pause', 'resume', 'out']]]);
  });

  test('shows the last minute of the day', () => {
    const blocks = calculateCalendarWorkBlocks([
      entry('late-in', 'clock_in', '2026-09-17T21:59:00.000Z'),
      entry('late-out', 'clock_out', MIDNIGHT),
    ]);
    expect(blocks.map((block) => block.startEntry.id)).toEqual(['late-in']);
  });

  test('ends with a break that ends there, and the next day shows no work without a start', () => {
    const blocks = calculateCalendarWorkBlocks([
      entry('in', 'clock_in', '2026-09-17T18:00:00.000Z'),
      entry('pause', 'break_start', '2026-09-17T21:00:00.000Z'),
      entry('resume', 'break_end', MIDNIGHT),
      entry('out', 'clock_out', '2026-09-18T00:00:00.000Z'),
    ]);
    expect(blocks.map((block) => block.endEntry?.id)).toEqual(['resume']);
    expect(
      blocks.map((block) => block.segments.map((segment) => [segment.type, segment.start, segment.end])),
    ).toEqual([
      [
        ['work', '2026-09-17T18:00:00.000Z', '2026-09-17T21:00:00.000Z'],
        ['break', '2026-09-17T21:00:00.000Z', MIDNIGHT],
      ],
    ]);
  });

  test('ends with a break and its clock-out there, and a break of the next day starts its own block', () => {
    const blocks = calculateCalendarWorkBlocks([
      entry('in', 'clock_in', '2026-09-17T18:00:00.000Z'),
      { ...entry('pause', 'break_start', '2026-09-17T21:30:00.000Z'), activityKind: 'break' },
      { ...entry('resume', 'break_end', MIDNIGHT), activityKind: 'break' },
      { ...entry('out', 'clock_out', MIDNIGHT), activityKind: 'break' },
      { ...entry('next-in', 'clock_in', MIDNIGHT), activityKind: 'break' },
      { ...entry('next-out', 'clock_out', '2026-09-17T22:30:00.000Z'), activityKind: 'break' },
    ]);
    expect(blocks.map(({ sourceEntries }) => sourceEntries.map((source) => source.id))).toEqual([
      ['in', 'pause', 'resume', 'out'],
      ['next-in', 'next-out'],
    ]);
  });

  test('ends with a changed break that lasts until then without a clock-out', () => {
    const blocks = calculateCalendarWorkBlocks([
      { ...entry('in', 'clock_in', '2026-09-17T18:00:00.000Z'), activityKind: 'break' },
      { ...entry('resume', 'break_end', MIDNIGHT), activityKind: 'break' },
    ]);
    expect(blocks.map(({ end, segments }) => [end, segments.map(({ type }) => type)])).toEqual([
      [MIDNIGHT, ['break']],
    ]);
  });
});

test('a break start during a break leaves the entry details one break, from the first start', () => {
  const [block] = calculateCalendarWorkBlocks([
    entry('in', 'clock_in', '2026-09-17T06:00:00.000Z'),
    entry('pause', 'break_start', '2026-09-17T07:00:00.000Z'),
    entry('pause-again', 'break_start', '2026-09-17T07:20:00.000Z'),
    entry('resume', 'break_end', '2026-09-17T07:30:00.000Z'),
    entry('out', 'clock_out', '2026-09-17T09:00:00.000Z'),
  ]);
  if (!block) throw new Error('The day keeps its block.');
  expect(
    createSessionFromCalendarBlock(block, NOW).breaks?.map(({ breakStart, breakEnd }) => [
      breakStart.id,
      breakEnd?.id,
    ]),
  ).toEqual([['pause', 'resume']]);
  expect(block.segments.map(({ type }) => type)).toEqual(['work', 'break', 'work']);
});

test('work shorter than a minute before a break does not name the block', () => {
  const [block] = calculateCalendarWorkBlocks([
    entry('in', 'clock_in', '2026-09-17T06:16:00.000Z'),
    entry('pause', 'break_start', '2026-09-17T06:16:20.000Z'),
    entry('out', 'clock_out', '2026-09-17T08:00:00.000Z'),
  ]);
  if (!block) throw new Error('The day keeps its block.');
  expect(shownActivityKind(block, getCalendarBlockDisplaySegments(block, NOW))).toBe('break');
});

test('a block whose work and break are each shorter than a minute is named by its work', () => {
  const [block] = calculateCalendarWorkBlocks([
    entry('in', 'clock_in', '2026-09-17T06:16:00.000Z'),
    entry('pause', 'break_start', '2026-09-17T06:16:40.000Z'),
    entry('out', 'clock_out', '2026-09-17T06:17:20.000Z'),
  ]);
  if (!block) throw new Error('The day keeps its block.');
  expect(shownActivityKind(block, getCalendarBlockDisplaySegments(block, NOW))).toBe('work');
});

test('a live shift on a job that ends in a break keeps its clock-out in its block', () => {
  // Live capture ends the break and the shift at the same instant; both carry the break, which has no job.
  const ofTheBreak = { jobId: null, activityKind: 'break' } as const;
  const blocks = calculateCalendarWorkBlocks([
    entry('in', 'clock_in', '2026-09-17T06:00:00.000Z'),
    { ...entry('pause', 'break_start', '2026-09-17T10:00:00.000Z'), ...ofTheBreak },
    { ...entry('pause-end', 'break_end', '2026-09-17T10:30:00.000Z'), ...ofTheBreak },
    { ...entry('out', 'clock_out', '2026-09-17T10:30:00.000Z'), ...ofTheBreak },
  ]);
  expect(
    blocks.map(({ endEntry, sourceEntries }) => [endEntry?.id, sourceEntries.map((source) => source.id)]),
  ).toEqual([['out', ['in', 'pause', 'pause-end', 'out']]]);
});

test('a final break corrected to work keeps the simultaneous clock-out on the job', () => {
  const corrected = { jobId: null, activityKind: 'work', correctionApplicationId: 'change' } as const;
  const entries = [
    entry('in', 'clock_in', '2026-09-17T06:00:00.000Z'),
    { ...entry('pause', 'break_start', '2026-09-17T10:00:00.000Z'), ...corrected },
    { ...entry('resume', 'break_end', '2026-09-17T12:30:00+02:00'), ...corrected },
    { ...entry('out', 'clock_out', '2026-09-17T10:30:00.000Z'), ...corrected },
  ];
  const [block] = calculateCalendarWorkBlocks(entries);
  expect(block?.endEntry?.id).toBe('out');
  expect(block?.sourceEntries).toEqual(entries);
  expect(block?.sharedBreakEndId).toBeUndefined();
  // The split used by deletion must not leave a second, hidden block holding the end.
  expect(splitIntoBlocks(entries)).toHaveLength(1);
});

test('a resumed job keeps its own clock-out even one second after the break end', () => {
  const blocks = splitIntoBlocks([
    entry('in', 'clock_in', '2026-09-17T06:00:00.000Z'),
    entry('pause', 'break_start', '2026-09-17T10:00:00.000Z'),
    { ...entry('resume', 'break_end', '2026-09-17T10:30:00.000Z'), jobId: null },
    { ...entry('out', 'clock_out', '2026-09-17T10:30:01.000Z'), jobId: null },
  ]);
  expect(blocks.map(({ startEntry, endEntry }) => [startEntry.id, endEntry?.id])).toEqual([
    ['in', 'resume'],
    ['resume', 'out'],
  ]);
});

const automatic = {
  ...getDefaultTimeTrackingSettings('10000000-0000-4000-8000-000000000001'),
  breakMode: 'automatic' as const,
  autoBreakThresholdMinutes: 360,
  autoBreakDurationMinutes: 30,
};

test('standby before a recorded break delays the automatic break by the standby time alone', () => {
  const [block] = calculateCalendarWorkBlocks([
    { ...entry('in', 'clock_in', '2026-09-17T06:00:00.000Z'), activityKind: 'standby' },
    entry('pause', 'break_start', '2026-09-17T07:00:00.000Z'),
    entry('resume', 'break_end', '2026-09-17T07:15:00.000Z'),
    entry('out', 'clock_out', '2026-09-17T13:15:00.000Z'),
  ]);
  if (!block) throw new Error('The day keeps its block.');
  const session = createSessionFromCalendarBlock(block, NOW, automatic);
  expect(session.breakDayPosition).toBeUndefined();
  expect(
    session.breaks?.map(({ breakStart, breakEnd }) => [breakStart.timestamp, breakEnd?.timestamp]),
  ).toEqual([['2026-09-17T12:30:00.000Z', '2026-09-17T13:00:00.000Z']]);
  expect(createSessionFromCalendarBlock(block, NOW).breaks?.map(({ breakStart }) => breakStart.id)).toEqual([
    'pause',
  ]);
});

test.each([
  { first: 4369, second: 10994, third: 6237, last: 0 },
  { first: 603, second: 3006, third: 17870, last: 121 },
])(
  'details keep the third job’s share at exactly six hours, with $last seconds after it',
  ({ first, second, third, last }) => {
    const at = (seconds: number) => new Date(Date.UTC(2026, 8, 17, 6) + seconds * 1000).toISOString();
    const start = first + second + 3600;
    const end = start + third;
    const block = calculateCalendarWorkBlocks([
      entry('in', 'clock_in', at(0)),
      entry('leave', 'clock_out', at(first)),
      entry('next', 'clock_in', at(first)),
      entry('pause', 'break_start', at(first + second - 60)),
      { ...entry('resume', 'break_end', at(first + second)), activityKind: 'standby' },
      entry('out', 'clock_out', at(start)),
      entry('third', 'clock_in', at(start)),
      entry('finish', 'clock_out', at(end)),
      ...(last ? [entry('last', 'clock_in', at(end)), entry('done', 'clock_out', at(end + last))] : []),
    ])[2];
    if (!block) throw new Error('The day keeps the third job.');
    const { breakPolicy, breakDayPosition } = createSessionFromCalendarBlock(block, NOW, automatic);
    const ranges = getAutomaticBreakRanges(block.start, block.end, breakPolicy, breakDayPosition);
    expect(ranges).toEqual([{ breakStart: new Date(at(end + last - 1800)), breakEnd: new Date(at(end)) }]);
  },
);

test.each([
  { hiddenMs: 1999, shareMs: 0 },
  { hiddenMs: 2000, shareMs: 237_000 },
])('a hidden $hiddenMs ms job counts toward the 30-minute threshold in details', ({ hiddenMs, shareMs }) => {
  const at = (ms: number) => new Date(Date.UTC(2026, 8, 17, 6) + ms).toISOString();
  const blocks = calculateCalendarWorkBlocks([
    entry('in', 'clock_in', at(0)),
    entry('out', 'clock_out', at(60_000)),
    entry('second', 'clock_in', at(60_000)),
    entry('leave', 'clock_out', at(835_000)),
    entry('third', 'clock_in', at(835_000)),
    entry('finish', 'clock_out', at(1_798_000)),
    entry('last', 'clock_in', at(1_798_000)),
    entry('done', 'clock_out', at(1_798_000 + hiddenMs)),
  ]);
  expect(blocks).toHaveLength(3);
  const block = blocks[1];
  if (!block) throw new Error('The day keeps the second job.');
  const { breakPolicy, breakDayPosition } = createSessionFromCalendarBlock(block, NOW, {
    ...automatic,
    autoBreakThresholdMinutes: 30,
    autoBreakDurationMinutes: 20,
  });
  const ranges = getAutomaticBreakRanges(block.start, block.end, breakPolicy, breakDayPosition);
  expect(ranges.map(({ breakStart, breakEnd }) => breakEnd.getTime() - breakStart.getTime())).toEqual(
    shareMs ? [shareMs] : [],
  );
});

test.each([0, 1])('a break overlapping the edited block by %i ms has no empty share', (overlap) => {
  const end = Date.UTC(2026, 8, 17, 6, 9, 44);
  const ranges = getAutomaticBreakRanges(
    new Date(end - 524_000),
    new Date(end),
    { ...automatic, autoBreakThresholdMinutes: 30, autoBreakDurationMinutes: 20 },
    {
      countsTowardBreak: true,
      beforeMinutes: 72 / 60,
      afterMinutes: 20 - overlap / 60_000,
      hiddenMinutes: (4000 + overlap) / 60_000,
    },
  );
  expect(ranges).toEqual(overlap ? [{ breakStart: new Date(end - overlap), breakEnd: new Date(end) }] : []);
});

test("a day counts by the rule at its last recorded entry, not at the calendar's own day end", () => {
  // Work from 12:00 in Berlin; the automatic rule replaces the manual one at 20:00.
  const steps = { autoBreakThresholdMinutes: 360, autoBreakDurationMinutes: 30, secondStep: null };
  const settings = {
    ...getDefaultTimeTrackingSettings('10000000-0000-4000-8000-000000000001'),
    ...steps,
    breakMode: 'automatic' as const,
    breakPolicyHistory: [
      { ...steps, breakMode: 'manual' as const, effectiveFrom: '2026-01-01T00:00:00.000Z' },
      { ...steps, breakMode: 'automatic' as const, effectiveFrom: '2026-09-16T18:00:00.000Z' },
    ],
  };
  const start = entry('in', 'clock_in', '2026-09-16T10:00:00.000Z');
  const nextDay = [
    entry('next-in', 'clock_in', '2026-09-17T06:00:00.000Z'),
    entry('next-out', 'clock_out', '2026-09-17T08:00:00.000Z'),
  ];
  const ruleOf = (day: TimeEntry[]) => {
    const [block] = calculateCalendarWorkBlocks([...day, ...nextDay]);
    if (!block) throw new Error('The day keeps its block.');
    const shown = createSessionFromCalendarBlock(block, NOW, settings).breakPolicy?.breakMode;
    expect(shown).toBe(dayBreakPolicy(settings, day, false).breakMode);
    return shown;
  };
  expect(ruleOf([start])).toBe('manual');
  // A clock-out at midnight closes the day it ends.
  expect(ruleOf([start, entry('out', 'clock_out', '2026-09-16T22:00:00.000Z')])).toBe('automatic');
});
