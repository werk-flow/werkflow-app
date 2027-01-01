import assert from 'node:assert/strict';
import type { RpcOutcome } from './action-boundary-world';
import type { InMemoryTables } from './in-memory-admin';

// The SQL tests cover the locks and permissions. Keep the revision check and
// insert synchronous so two action calls see the same ordering as in Postgres.
export function insertManualTimeEntries(tables: InMemoryTables, args: Record<string, unknown>): RpcOutcome {
  const revisions = (tables.time_timeline_revisions ??= []);
  const current = revisions.find((row) => row.organization_id === args.p_organization_id);
  const revision = current ?? { organization_id: args.p_organization_id, revision: 0 };
  if (revision.revision !== args.p_timeline_revision)
    return { data: null, error: { code: 'P0001', message: 'timeline_changed' } };
  assert.ok(Array.isArray(args.p_entries));
  const now = '2026-11-04T12:00:00.000Z';
  const data = args.p_entries.map((entry: Record<string, unknown>) => ({
    ...entry,
    id: crypto.randomUUID(),
    organization_id: args.p_organization_id,
    user_id: args.p_user_id,
    is_manual: true,
    status: args.p_status,
    reviewed_by: args.p_status === 'approved' ? args.p_actor_id : null,
    reviewed_at: args.p_status === 'approved' ? now : null,
    created_at: now,
    updated_at: now,
  }));
  (tables.time_entries ??= []).push(...data);
  if (!current) revisions.push(revision);
  revision.revision = Number(revision.revision) + data.length;
  return { data, error: null };
}
