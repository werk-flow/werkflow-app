import assert from 'node:assert/strict';
import type { saveEntryBlock } from '@/lib/time-tracking/entry-block-actions';
import type { InMemoryTables } from './in-memory-admin';

type Edit = Parameters<typeof saveEntryBlock>[0];

/** The office adds an approved break. Only the two pending endpoints are up for review. */
export async function checkApprovalDetails(
  tables: InMemoryTables,
  reset: (role: 'buero') => void,
  save: (edit: Partial<Edit>) => ReturnType<typeof saveEntryBlock>,
): Promise<void> {
  reset('buero');
  const [start, , , end, foreign] = tables.time_entries ?? [];
  assert.ok(start && end && foreign);
  const pending = { created_at: start.created_at, status: 'pending' };
  Object.assign(start, pending, { timestamp: '2026-07-15T06:00:00.000Z' });
  Object.assign(end, pending);
  Object.assign(foreign, pending);
  tables.time_entries = [start, end, foreign];
  const versionOf = ({ id, updated_at }: Record<string, unknown>) => ({
    id: String(id),
    version: String(updated_at),
  });
  const entries = [start, end].map(versionOf);
  const addedBreaks = [{ start: '2026-07-15T10:00:00.000Z', end: '2026-07-15T10:30:00.000Z' }];
  assert.deepEqual(await save({ entries, addedBreaks }), { success: true });
  // The in-memory insert leaves database defaults to the fixture.
  for (const row of tables.time_entries.slice(3))
    Object.assign(row, { updated_at: start.updated_at, created_at: start.created_at });
  tables.employee_records = (tables.organization_members ?? []).map(({ user_id, organization_id }) => ({
    id: user_id,
    user_id,
    organization_id,
    exit_date: null,
    personnel_access_lifecycles: [],
    personnel_onboarding_requirements: [],
  }));
  const { getPendingSessionDetails, getPendingSessions } = await import('@/lib/time-tracking/review-actions');
  const queue = await getPendingSessions();
  assert.ok(queue.success);
  assert.deepEqual(
    queue.sessions.map((s) => s.entryIds),
    [[start.id, end.id]],
  );
  const result = await getPendingSessionDetails(entries);
  assert.ok(result.success);
  const [block] = result.blocks;
  assert.ok(block?.sourceEntries);
  assert.equal(result.blocks.length, 1);
  assert.equal(block.breaks?.length, 1);
  assert.equal(block.sourceEntries.length, 4);
  assert.equal((await getPendingSessionDetails([versionOf(foreign)])).success, false);
  assert.equal((await getPendingSessionDetails(entries.slice(0, 1))).success, false);
  const stale = entries.map(({ id }) => ({ id, version: '2026-07-14T06:00:00.000Z' }));
  assert.equal((await getPendingSessionDetails(stale)).success, false);
  const opened = block.sourceEntries.map(({ id, updatedAt }) => ({ id, version: updatedAt }));
  const changes = block.sourceEntries.map(({ id, timestamp }) => ({
    id,
    timestamp: timestamp.replace('07-15', '07-16'),
  }));
  assert.deepEqual(await save({ entries: opened, changes }), { success: true });
}
