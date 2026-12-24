import { expect, test } from 'bun:test';
import { sortTimeEntries, type RecordedTimeEntry } from './time-entries';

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
