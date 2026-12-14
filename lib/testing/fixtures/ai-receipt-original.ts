// The Lieferschein of an approved receipt (KI-18b, werk-flow/werkflow-planning#544), through the
// real turn route, decide action and storage adapter: the approve copies the thread file into a new
// document's folder, queued for the storage purge before the copy, and the decision carries that
// copy for the booking to file in its transaction. A change that did not run discards the copy; a
// booked one keeps it. supabase/tests/ai_goods_receipt.sql proves the filing itself.
import assert from 'node:assert/strict';
import { installInMemoryBucket } from './in-memory-bucket';
import { CALLER_ID, ORGANIZATION_A, signInAs, tableRows } from './action-boundary-world';
import { RECEIPT } from './ai-receipt-boundaries';
import { installAiToolWorld } from './ai-tool-world';
import { THREAD_ID, postTurn, readTurn, resetAiTables } from './ai-turn-world';
import { lieferscheinPdf } from './lieferschein-files';
import { attachFile } from './lieferscheine';
import { z } from '@/lib/zod';

const writes: string[] = [];
const bucket = installInMemoryBucket(writes);
const world = await installAiToolWorld();
const { decideKiChanges } = await import('@/lib/ai/approval-actions');

/** What the decide action sent: the purge queue's paths in order, and each decision's payloads. */
const queued: string[] = [];
const decided: unknown[] = [];
/** The tools the fake decision reports as written; the in-memory card fails a receipt otherwise. */
let booked: string[] = [];
/** How many purge queue calls fail next, as a queue that is down for a moment. */
let queueFailures = 0;
const answer = world.rpc;
world.rpc = async (call) => {
  if (call.name === 'queue_storage_purge') {
    if (queueFailures > 0) {
      queueFailures -= 1;
      return { data: null, error: { message: 'connection reset' } };
    }
    const paths = call.args.p_paths;
    if (Array.isArray(paths)) queued.push(...paths.map(String));
    writes.push('queue');
    return { data: null, error: null };
  }
  const outcome = await answer(call);
  if (call.name !== 'decide_ai_card' || outcome.error) return outcome;
  decided.push(call.args.p_arguments);
  return { ...outcome, data: { ...Object(outcome.data), written: booked } };
};

/** The buero member's proposed receipt from their own Lieferschein PDF; returns its approval id. */
async function propose(): Promise<{ approvalId: string; source: string }> {
  resetAiTables(world);
  signInAs(world, 'buero');
  world.tables.ai_thread_files = [];
  world.tables.ai_threads = [
    { id: THREAD_ID, organization_id: ORGANIZATION_A, user_id: CALLER_ID, title: 'Lieferschein' },
  ];
  attachFile(world, bucket, { body: lieferscheinPdf('sauber'), mimeType: 'application/pdf', pages: 1 });
  const response = await postTurn(`[replay:werkzeug] ${JSON.stringify(RECEIPT)}`);
  assert.equal(response.status, 200);
  await readTurn(world, response);
  const [approval, ...more] = tableRows(world, 'ai_approvals');
  const [file] = tableRows(world, 'ai_thread_files');
  if (!approval || more.length > 0 || !file) throw new Error('the turn must leave one approval and one file');
  return { approvalId: String(approval.id), source: String(file.storage_path) };
}

const approve = (approvalId: string) =>
  decideKiChanges({
    organizationId: ORGANIZATION_A,
    threadId: THREAD_ID,
    approvalIds: [approvalId],
    decision: 'approve',
  });

/** The copy the last decision carried for the booking. */
function stagedCopy(approvalId: string): { documentId: string; storagePath: string } {
  const payloads = z.record(z.string(), z.unknown()).parse(decided.at(-1));
  const payload = z
    .object({ staged: z.object({ documentId: z.string(), storagePath: z.string() }) })
    .safeParse(payloads[approvalId]);
  assert.ok(payload.success, 'the decision must carry the copy for the booking');
  return payload.data.staged;
}

// A booked receipt keeps its copy: queued for the purge first, copied into the new document's
// folder with the file's bytes, and carried by the decision.
{
  const { approvalId, source } = await propose();
  writes.length = 0;
  booked = ['wareneingang_vorschlagen'];
  await approve(approvalId);
  const copy = stagedCopy(approvalId);
  assert.ok(
    copy.storagePath.startsWith(`${ORGANIZATION_A}/${copy.documentId}/`),
    'the copy lies in its document',
  );
  assert.deepEqual(queued.at(-1), copy.storagePath);
  assert.deepEqual(writes, ['queue', `copy ${copy.storagePath}`], 'the key must be queued before the copy');
  assert.deepEqual(bucket.get(copy.storagePath)?.body, bucket.get(source)?.body, 'the copy keeps the bytes');
}

// A change that did not run discards its copy at once.
{
  const { approvalId } = await propose();
  writes.length = 0;
  booked = [];
  await approve(approvalId);
  const copy = stagedCopy(approvalId);
  assert.equal(bucket.has(copy.storagePath), false, 'a copy the booking did not take must not stay');
  assert.deepEqual(writes, ['queue', `copy ${copy.storagePath}`, `delete ${copy.storagePath}`]);
}

// A queue that is down for a moment refuses the decision before it runs: the card keeps waiting,
// and the same approve then copies and books.
{
  const { approvalId } = await propose();
  const before = decided.length;
  writes.length = 0;
  queueFailures = 1;
  booked = ['wareneingang_vorschlagen'];
  const refused = await approve(approvalId);
  assert.deepEqual(
    [refused.success, refused.success ? null : refused.error, decided.length - before, writes],
    [false, 'load_failed', 0, []],
    'a staging that may work on a retry must run no decision and copy nothing',
  );
  assert.equal(tableRows(world, 'ai_approvals')[0]?.status, 'pending', 'the card must keep waiting');
  assert.equal((await approve(approvalId)).success, true, 'the same card must be approvable again');
  assert.ok(bucket.has(stagedCopy(approvalId).storagePath), 'the retry must copy the Lieferschein');
}

// A Lieferschein that is gone goes to the booking as no copy, which it refuses for good.
{
  const { approvalId } = await propose();
  world.tables.ai_thread_files = [];
  writes.length = 0;
  booked = [];
  await approve(approvalId);
  const payloads = z.record(z.string(), z.unknown()).parse(decided.at(-1));
  assert.ok(
    z.object({ staged: z.null() }).safeParse(payloads[approvalId]).success,
    'the decision must carry no copy for a file that is gone',
  );
  assert.deepEqual(writes, [], 'no copy may be made of a file that is gone');
}
