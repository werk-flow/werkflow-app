// Entered time in the world of running-time-correction-world.ts, its approved corrections, and the
// calendar's block save through the real action over the in-memory database.
import assert from 'node:assert/strict';
import type { TimeEntryType } from '@/lib/time-tracking/types';
import { ORGANIZATION_A } from './action-boundary-world';
import { createInMemoryAdmin } from './in-memory-admin';
import {
  adminId,
  approveLatest,
  approveRequest,
  as,
  at,
  boundary,
  fileRequest,
  goTo,
  newId,
  onTheWeb,
  rowsOf,
  text,
  workerId,
  workerRecordId,
  world,
  type Submission,
} from './running-time-correction-world';

const { saveEntryBlock } = await import('@/lib/time-tracking/entry-block-actions');

const correctionFunctions = world.rpc;
world.rpc = async (call) => {
  if (call.name !== 'save_time_entry_block' && call.name !== 'update_time_entry')
    return correctionFunctions(call);
  const { data, error } = await createInMemoryAdmin(world.tables).rpc(call.name, call.args);
  // The table's default for a new break.
  for (const row of rowsOf('time_entries')) row.operation_id ??= null;
  return { data, error: error && { ...error, message: error.message ?? error.code } };
};

/** Records one entered time and answers its id. */
export function enter(entryType: TimeEntryType, time: string, job: string | null = null): string {
  const id = newId();
  rowsOf('time_entries').push({
    id,
    organization_id: ORGANIZATION_A,
    user_id: workerId,
    entry_type: entryType,
    timestamp: at(time),
    job_id: job,
    is_manual: true,
    status: 'approved',
    operation_id: null,
    reviewed_by: null,
    reviewed_at: null,
    created_at: at('00:00'),
    updated_at: at('00:00'),
  });
  return id;
}
/** Records a block and answers the ids of its start and its end. */
export const work = (from: string, until: string, job: string | null = null): [string, string] => [
  enter('clock_in', from, job),
  enter('clock_out', until),
];

type Change = Pick<Submission, 'kind' | 'proposedFacts'>;

/** Files a correction the next evening, of an entered time or without one, and the office approves it. */
export async function correct(entry: string | null, change: Change): Promise<void> {
  goTo('42:00');
  as('employee');
  const source = entry === null ? null : { kind: 'legacy_entry' as const, id: entry };
  assert.equal(await onTheWeb({ ...change, source }), 'accepted');
  assert.equal(await approveLatest(), 'approved');
}
export const move = (entry: string, entryType: TimeEntryType, to: string) =>
  correct(entry, { kind: 'edit', proposedFacts: [boundary(entryType, to)] });

type Edit = Parameters<typeof saveEntryBlock>[0];

/** The office saves a block, in the calendar's details. */
export async function save(
  ids: readonly string[],
  edit: Partial<Pick<Edit, 'changes' | 'addedBreaks' | 'removedIds'>>,
): Promise<string> {
  as('admin');
  const result = await saveEntryBlock({
    organizationId: ORGANIZATION_A,
    userId: workerId,
    entries: ids.map((id) => ({
      id,
      version: text(rowsOf('time_entries').find((row) => row.id === id)?.updated_at),
    })),
    changes: [],
    addedBreaks: [],
    removedIds: [],
    ...edit,
  });
  return result.success ? 'saved' : result.error;
}
/**
 * An approved correction of a whole block entered from 08:00 to 12:00, stored as the database holds one:
 * the job it was recorded on before, and the proposed one after.
 */
export function storeForBlock(
  kind: 'edit' | 'delete' | 'reassign' | 'reclassify' | 'reallocate',
  [start, end]: [string, string],
  proposed: Submission['proposedFacts'],
  jobs: { recorded: string | null; proposed: string | null } = { recorded: null, proposed: null },
): void {
  const stored = rowsOf('time_entries').find(({ id }) => id === start);
  assert.equal(stored?.job_id, jobs.recorded, 'the block was recorded on another job');
  const snapshot = (facts: Submission['proposedFacts'], userId: string, jobId: string | null) => ({
    schemaVersion: 1,
    facts: facts.map((fact) => ({ jobId, activityKind: 'work', isManual: true, ...fact, userId })),
  });
  const recorded = [boundary('clock_in', '08:00'), boundary('clock_out', '12:00')];
  const { requestId } = fileRequest({
    p_subject_employee_record_id: workerRecordId,
    p_kind: kind,
    p_before_snapshot: snapshot(recorded, workerId, jobs.recorded),
    p_proposed_snapshot: snapshot(proposed, kind === 'reassign' ? adminId : workerId, jobs.proposed),
    p_source_fingerprint: 'v1',
    p_sources: [start, end].map((id) => ({ kind: 'legacy_entry', id, version: 'v1' })),
  });
  approveRequest({ p_request_id: requestId });
}
