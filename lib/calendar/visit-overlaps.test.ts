import { expect, test } from 'bun:test';
import { visitOverlaps } from './visit-overlaps';

const columns = [{ date: '2026-09-07' }, { date: '2026-09-08' }];
const first = { id: 'a', startAt: '2026-09-07T21:00Z', endAt: '2026-09-07T23:00Z' };
const second = { id: 'b', startAt: '2026-09-07T21:30Z', endAt: '2026-09-08T01:00Z' };

test('a shared visit conflicts once per person and Berlin date, only in the shown window', () => {
  const rows = new Map([
    ['one', [first, second]],
    ['two', [first, second]],
    ['unassigned', [first, second]],
  ]);
  const result = visitOverlaps(rows, columns);
  expect(result.count).toBe(4);
  expect(result.rows.get('one')?.ranges).toEqual(
    new Map([
      ['2026-09-07', ['23:30–24:00']],
      ['2026-09-08', ['00:00–01:00']],
    ]),
  );
  expect(visitOverlaps(rows, columns.slice(1)).count).toBe(2);
  rows.set('two', [first]);
  expect(visitOverlaps(rows, columns).rows.has('two')).toBe(false);
});

test('three concurrent visits make three pairs, excluding inactive, all-day and adjacent visits', () => {
  const third = { id: 'c', startAt: '2026-09-07T22:00Z', endAt: '2026-09-07T22:30Z' };
  const jobs = [
    first,
    second,
    third,
    { ...third, id: 'd', startAt: second.endAt, endAt: '2026-09-08T02:00Z' },
    { ...third, id: 'e', occurrenceStatus: 'cancelled' as const },
    { ...third, id: 'f', occurrenceStatus: 'skipped' as const },
    { ...third, id: 'g', timeKind: 'all_day' as const },
  ];
  const result = visitOverlaps(new Map([['one', jobs]]), columns.slice(1));
  expect(result.count).toBe(3);
  expect(result.rows.get('one')?.visits).toEqual(
    new Map(['a', 'b', 'c'].map((id) => [id, new Set(['2026-09-08'])])),
  );
});

test('one continuous warning covers touching and overlapping pairs but leaves gaps and counts intact', () => {
  const visit = (id: string, from: string, to: string) => ({
    id,
    startAt: '2026-09-07T' + from + '+02:00',
    endAt: '2026-09-07T' + to + '+02:00',
  });
  const jobs = [
    visit('a', '09:00', '14:00'),
    visit('b', '10:00', '11:00'),
    visit('c', '11:00', '12:00'),
    visit('d', '10:30', '11:30'),
    visit('e', '13:00', '14:00'),
  ];
  const result = visitOverlaps(new Map([['one', jobs]]), columns);
  expect(result.count).toBe(6);
  expect(result.rows.get('one')?.ranges.get('2026-09-07')).toEqual(['10:00–12:00', '13:00–14:00']);
  const touching = visitOverlaps(new Map([['one', jobs.slice(0, 3)]]), columns);
  expect(touching.count).toBe(2);
  expect(touching.rows.get('one')?.ranges.get('2026-09-07')).toEqual(['10:00–12:00']);
});

test('the repeated Berlin hour shows elapsed minutes instead of a backwards interval', () => {
  const jobs = [
    { id: 'outer', startAt: '2026-10-25T00:00Z', endAt: '2026-10-25T02:00Z' },
    { id: 'inner', startAt: '2026-10-25T00:45Z', endAt: '2026-10-25T01:15Z' },
  ];
  const date = '2026-10-25';
  const result = visitOverlaps(new Map([['one', jobs]]), [{ date }]);
  expect(result.rows.get('one')?.ranges.get(date)).toEqual(['02:45 · 30 min']);
});
