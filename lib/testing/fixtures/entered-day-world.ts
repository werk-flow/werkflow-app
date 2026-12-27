// Entered time in the world of running-time-correction-world.ts, its approved corrections, and the
// calendar's save and deletion of a block through the real actions over the in-memory database.
import assert from 'node:assert/strict';
import type { TimeEntryType } from '@/lib/time-tracking/types';
import { formatBerlinTime } from '@/lib/utils';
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
  jobId,
  minutes,
  newId,
  now,
  onTheWeb,
  otherJobId,
  rowsOf,
  text,
  workerId,
  workerRecordId,
  world,
  type Submission,
} from './running-time-correction-world';

const { approvedTimeOfJob } = await import('@/lib/orders/billing-time');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
const { deleteEntry, saveEntryBlock } = await import('@/lib/time-tracking/entry-block-actions');
const { readCorrectedJobTime } = await import('@/lib/time-tracking/job-entry-read');

const correctionFunctions = world.rpc;
world.rpc = async (call) => {
  if (call.name !== 'save_time_entry_block') return correctionFunctions(call);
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

/** The entries as the calendar showed them. */
const named = (ids: readonly string[]) => ({
  organizationId: ORGANIZATION_A,
  userId: workerId,
  entries: ids.map((id) => ({
    id,
    version: text(rowsOf('time_entries').find((row) => row.id === id)?.updated_at),
  })),
});

/** The office deletes a block, in the calendar's details. A refusal answers the time it names as well. */
export async function remove(ids: readonly string[]): Promise<string> {
  as('admin');
  const result = await deleteEntry(named(ids));
  if (result.success) return 'deleted';
  return 'at' in result ? `${result.error} ${formatBerlinTime(result.at)}` : result.error;
}

/** The office saves a block, in the calendar's details. */
export async function save(
  ids: readonly string[],
  edit: Partial<Pick<Edit, 'changes' | 'addedBreaks' | 'removedIds'>>,
): Promise<string> {
  as('admin');
  const result = await saveEntryBlock({
    ...named(ids),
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

type WorkAndBreak = { work: number; break: number };

/** What the week and the Zeitkonto count in minutes, and the billing of each job in thousandths of an hour. */
type CountedTime = {
  week: WorkAndBreak;
  zeitkonto: WorkAndBreak;
  billed: Record<string, { work: number; travel: number }>;
};

/** What the week, the Zeitkonto and each job's billing count of the entered time, the next evening. */
export async function countedNow(): Promise<CountedTime> {
  goTo('42:00');
  const { week, zeitkonto } = await minutes();
  const read = await readCorrectedJobTime(createSupabaseAdminClient(), {
    organizationId: ORGANIZATION_A,
    jobIds: [jobId, otherJobId],
    onlyUserId: null,
  });
  assert.ok(read);
  const billed = read.map(({ jobId: job, entries }) => {
    const sources = approvedTimeOfJob(job, entries, new Date(now()));
    const of = (kind: string) => sources.find((source) => source.kind === kind)?.thousandths ?? 0;
    return [job, { work: of('time'), travel: of('travel') }] as const;
  });
  return { week, zeitkonto, billed: Object.fromEntries(billed) };
}
