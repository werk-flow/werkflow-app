import { describe, expect, test } from 'bun:test';
import {
  TIME_ENTRY_TYPES,
  goesOnAsBreak,
  isBreakEndFollowedByClockIn,
  resumesAtBreakEnd,
  sortTimeEntries,
  type RecordedTimeEntry,
  type TimeEntryType,
} from './time-entries';

const entry = (entryType: TimeEntryType, timestamp: string) => ({ entryType, timestamp });

describe('A clock-in after a break end', () => {
  test.each([
    ['at the break end', '2026-11-04T07:30:00.000Z', '2026-11-04T07:30:00.000Z', true],
    [
      'a millisecond later, as the former clock wrote it',
      '2026-11-04T07:30:00.000Z',
      '2026-11-04T07:30:00.001Z',
      true,
    ],
    [
      'a millisecond later, in the next calendar minute',
      '2026-11-04T07:30:59.999Z',
      '2026-11-04T07:31:00.000Z',
      true,
    ],
    ['just under a minute later', '2026-11-04T07:30:20.000Z', '2026-11-04T07:31:19.999Z', true],
    ['across midnight in Berlin', '2026-11-04T22:59:59.999Z', '2026-11-04T23:00:00.000Z', true],
    ['a minute later', '2026-11-04T07:30:20.000Z', '2026-11-04T07:31:20.000Z', false],
    ['a minute later across midnight', '2026-11-04T22:59:30.000Z', '2026-11-04T23:00:30.000Z', false],
    ['before it', '2026-11-04T07:30:00.001Z', '2026-11-04T07:30:00.000Z', false],
  ])('%s goes on with the work: %#', (_name, breakEnd, clockIn, resumes) => {
    const pair = [entry('break_end', breakEnd), entry('clock_in', clockIn)] as const;
    expect(resumesAtBreakEnd(...pair)).toBe(resumes);
    expect(isBreakEndFollowedByClockIn(pair, 0)).toBe(resumes);
  });

  test('is the only pair that goes on', () => {
    const types: TimeEntryType[] = ['clock_in', 'clock_out', 'break_start', 'break_end'];
    const at = '2026-11-04T07:30:00.000Z';
    const pairs = types.flatMap((first) => types.map((second) => [first, second] as const));
    expect(pairs.filter(([first, second]) => resumesAtBreakEnd(entry(first, at), entry(second, at)))).toEqual(
      [['break_end', 'clock_in']],
    );
    expect(resumesAtBreakEnd(null, entry('clock_in', at))).toBe(false);
  });
});

test('Only a clock-in and a break end that carry the activity "break" go on as a break', () => {
  const goingOn = (activityKind?: 'break' | 'work') =>
    TIME_ENTRY_TYPES.filter((entryType) => goesOnAsBreak({ entryType, activityKind }));
  expect(goingOn('break')).toEqual(['clock_in', 'break_end']);
  expect(goingOn('work')).toEqual([]);
  expect(goingOn()).toEqual([]);
});

const entryOf = (id: string, createdAt?: string): RecordedTimeEntry => ({
  id,
  userId: 'anna',
  entryType: 'clock_in',
  timestamp: '2026-12-23T07:00:00.000Z',
  jobId: null,
  status: 'approved',
  createdAt,
});
const idsOf = (entries: RecordedTimeEntry[]) => sortTimeEntries(entries).map(({ id }) => id);

test('two entries at one instant sort by their creation, and without one they keep the order they have', () => {
  expect(idsOf([entryOf('b', '2026-12-23T09:00:00Z'), entryOf('c', '2026-12-23T08:00:00Z')])).toEqual([
    'c',
    'b',
  ]);
  expect(idsOf([entryOf('b'), entryOf('a')])).toEqual(['b', 'a']);
});
