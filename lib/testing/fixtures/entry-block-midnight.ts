import assert from 'node:assert/strict';
import type { deleteEntry, saveEntryBlock } from '@/lib/time-tracking/entry-block-actions';
import type { InMemoryTables } from './in-memory-admin';

type Edit = Parameters<typeof saveEntryBlock>[0];
type Block = Parameters<typeof deleteEntry>[0];
type MidnightFixture = {
  tables: InMemoryTables;
  reset: () => void;
  segment: (start: string, end: string) => Record<string, unknown>;
  switchRule: (from: 'manual', to: 'automatic', at: string) => void;
  save: (edit: Partial<Edit>) => ReturnType<typeof saveEntryBlock>;
  remove: (block: Partial<Block>) => ReturnType<typeof deleteEntry>;
  calls: () => number;
};

const evening = '2026-07-31T16:00:00.000Z';
const midnight = '2026-07-31T22:00:00.000Z';
const before = '2026-07-31T21:59:00.000Z';
const after = '2026-07-31T22:01:00.000Z';
const morning = '2026-08-01T04:00:00.000Z';

/** Keep the unrelated rows to prove a deletion removes exactly the named pair. */
function monthEnd(world: MidnightFixture, start: string, end: string, closed: '07' | '08') {
  world.reset();
  const { tables } = world;
  const [first, , , last, ...others] = tables.time_entries ?? [];
  const [period] = tables.time_periods ?? [];
  assert.ok(first && last && period);
  period.period_start_date = `2026-${closed}-01`;
  period.period_end_date = `2026-${closed}-31`;
  first.timestamp = start;
  last.timestamp = end;
  tables.time_entries = [first, last, ...others];
  const entries = [first, last].map((row) => ({ id: String(row.id), version: String(row.updated_at) }));
  return { entries, others, period, startId: String(first.id), endId: String(last.id) };
}

/** A midnight end belongs to July for both deletion and the old and new sides of a save. */
export async function checkMidnightBlock(world: MidnightFixture): Promise<void> {
  const { tables, save, remove, calls } = world;
  for (const [start, end, closed, allowed] of [
    [evening, midnight, '08', true],
    [evening, midnight, '07', false],
    [evening, before, '08', true],
    [midnight, morning, '08', false],
  ] as const) {
    const { entries, others } = monthEnd(world, start, end, closed);
    const original = structuredClone(tables.time_entries);
    const result = await remove({ entries });
    assert.deepEqual(result, allowed ? { success: true } : { success: false, error: 'period_closed' });
    assert.equal(calls(), allowed ? 1 : 0);
    assert.deepEqual(tables.time_entries, allowed ? others : original);
  }

  for (const [oldEnd, end] of [
    [midnight, before],
    [before, midnight],
  ] as const) {
    const { entries, endId } = monthEnd(world, evening, oldEnd, '08');
    assert.deepEqual(await save({ entries, changes: [{ id: endId, timestamp: end }] }), { success: true });
    assert.equal(tables.time_entries?.find(({ id }) => id === endId)?.timestamp, end);
  }

  for (const closed of ['07', '08'] as const) {
    const { entries, startId, endId } = monthEnd(world, evening, midnight, closed);
    const original = structuredClone(tables.time_entries);
    const changes = [
      { id: startId, timestamp: midnight },
      { id: endId, timestamp: morning },
    ];
    assert.deepEqual(await save({ entries, changes }), { success: false, error: 'period_closed' });
    if (closed === '08')
      assert.deepEqual(await save({ entries, changes: [{ id: endId, timestamp: after }] }), {
        success: false,
        error: 'period_closed',
      });
    assert.deepEqual(tables.time_entries, original);
    assert.equal(calls(), 0);
  }

  // The office cannot turn a future end into a start by changing only its type.
  const { entries, startId, endId } = monthEnd(world, evening, '2999-07-31T14:00:00.000Z', '08');
  tables.time_entries = (tables.time_entries ?? []).filter(({ id }) => id !== startId);
  const original = structuredClone(tables.time_entries);
  const result = await save({
    entries: entries.filter(({ id }) => id === endId),
    changes: [{ id: endId, entryType: 'clock_in' }],
  });
  assert.deepEqual(result, { success: false, error: 'invalid_input' });
  assert.equal(calls(), 0);
  assert.deepEqual(tables.time_entries, original);

  await checkFinalBreak(world);
}

async function checkFinalBreak(world: MidnightFixture): Promise<void> {
  const { tables, save } = world;
  const { entries, period } = monthEnd(world, evening, midnight, '08');
  tables.time_periods = [];
  const finalBreak = { start: '2026-07-31T21:30:00.000Z', end: midnight };
  const unchanged = structuredClone(tables.time_entries);
  for (const [end, error] of [
    [after, 'manual_entries_span_days'],
    [finalBreak.start, 'break_start_not_before_end'],
  ] as const) {
    const result = await save({ entries, addedBreaks: [{ ...finalBreak, end }] });
    assert.deepEqual(result, { success: false, error });
    assert.deepEqual(tables.time_entries, unchanged);
  }
  tables.time_periods = [period];
  assert.deepEqual(await save({ entries, addedBreaks: [finalBreak] }), { success: true });
  assert.equal(tables.time_entries?.find((row) => row.entry_type === 'break_end')?.timestamp, midnight);

  // The automatic source day starts where the manual target day ends.
  world.switchRule('manual', 'automatic', '2026-07-14T23:00:00.000Z');
  const targetEnd = '2026-07-14T22:00:00.000Z';
  const [first, next, nextEnd, last] = tables.time_entries ?? [];
  assert.ok(first && next && nextEnd && last);
  Object.assign(next, { entry_type: 'clock_in', timestamp: targetEnd });
  Object.assign(nextEnd, { entry_type: 'clock_out', timestamp: '2026-07-15T03:00:00.000Z' });
  const changes = [
    { id: String(first.id), timestamp: '2026-07-14T16:00:00.000Z' },
    { id: String(last.id), timestamp: targetEnd },
  ];
  const addedBreaks = [{ start: '2026-07-14T21:30:00.000Z', end: targetEnd }];
  const original = structuredClone(tables.time_entries);
  tables.time_segments = [world.segment('2026-07-14T20:00:00.000Z', '2026-07-14T21:00:00.000Z')];
  assert.deepEqual(await save({ entries, changes, addedBreaks }), {
    success: false,
    error: 'overlapping_time_block',
  });
  tables.time_segments = [];
  assert.deepEqual(tables.time_entries, original);
  assert.deepEqual(await save({ entries, changes, addedBreaks }), { success: true });
  assert.equal(last.timestamp, targetEnd);
  assert.equal(next.timestamp, targetEnd);
}
