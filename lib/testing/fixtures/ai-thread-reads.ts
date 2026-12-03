// The chat page's reads over the real turn route (werk-flow/werkflow-planning#530):
// a thread the caller wrote reads back as its window and in the list; another
// person's thread, another organization and a lost membership read nothing; and
// an answer a poisoned document talked the model into reads back as written (B21).
// Each block states one invariant; a failing assert names it.
import assert from 'node:assert/strict';
import { ORGANIZATION_B, signInAs, tableRows } from './action-boundary-world';
import {
  OTHER_USER_ID,
  THREAD_ID,
  installAiTurnWorld,
  postTurn,
  readTurn,
  resetAiTables,
} from './ai-turn-world';

const world = await installAiTurnWorld();
signInAs(world, 'employee');
const organizationId = world.memberships[0]?.orgId ?? '';
const { getAiThreadPage, getAiThreadWindow } = await import('@/lib/ai/thread-reads');

// The caller's thread opens with both messages, oldest first, under the keys the live turn uses.
const commandId = crypto.randomUUID();
await readTurn(world, await postTurn('Wie entlüfte ich einen Heizkörper?', { commandId }));
{
  const window = await getAiThreadWindow({ organizationId, threadId: THREAD_ID });
  assert.ok(window.success, 'the author reads their own thread');
  // The stand-in database keeps table order (in-memory-admin.ts), so the order is the browser journey's to prove.
  assert.deepEqual(
    window.window.messages.map((message) => [message.key, message.role, message.status]).toSorted(),
    [
      [`${commandId}:assistant`, 'assistant', 'complete'],
      [`${commandId}:user`, 'user', 'complete'],
    ],
    'the window holds the message and its answer under their command keys',
  );
  assert.equal(window.window.hasOlder, false);
  const page = await getAiThreadPage({ organizationId });
  assert.ok(page.success);
  assert.deepEqual(
    page.threads.map((thread) => [thread.id, thread.title]),
    [[THREAD_ID, 'Wie entlüfte ich einen Heizkörper?']],
    'the list shows the thread under its first message',
  );
}

// Another person's thread in the same organization is neither listed nor opened.
{
  const otherThread = '40000000-0000-4000-8000-000000000002';
  tableRows(world, 'ai_threads').push({
    id: otherThread,
    organization_id: organizationId,
    user_id: OTHER_USER_ID,
    title: 'Fremder Chat',
    updated_at: '2026-11-26T09:00:00.000Z',
  });
  const window = await getAiThreadWindow({ organizationId, threadId: otherThread });
  assert.deepEqual(
    window,
    { success: false, error: 'not_found' },
    "another person's thread must stay closed",
  );
  const page = await getAiThreadPage({ organizationId });
  assert.ok(page.success);
  assert.ok(
    !page.threads.some((thread) => thread.id === otherThread),
    "another person's thread must not be listed",
  );
}

// Another organization's id is refused before any read, and so is a caller without membership.
{
  const reads = world.adminClientRequests;
  assert.deepEqual(await getAiThreadWindow({ organizationId: ORGANIZATION_B, threadId: THREAD_ID }), {
    success: false,
    error: 'not_a_member',
  });
  assert.deepEqual(await getAiThreadPage({ organizationId: ORGANIZATION_B }), {
    success: false,
    error: 'not_a_member',
  });
  signInAs(world, null);
  assert.deepEqual(await getAiThreadPage({ organizationId }), { success: false, error: 'not_a_member' });
  assert.equal(world.adminClientRequests, reads, 'a refused read must reach no table');
  signInAs(world, 'employee');
}

// Threads of one instant across a page boundary: each is listed once, none is skipped.
{
  resetAiTables(world);
  const instant = '2026-11-26T09:00:00.000000+00:00';
  const ids = Array.from(
    { length: 31 },
    (_, index) => `41000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  );
  for (const id of ids)
    tableRows(world, 'ai_threads').push({
      id,
      organization_id: organizationId,
      user_id: world.callerId,
      title: id,
      updated_at: instant,
    });
  const first = await getAiThreadPage({ organizationId });
  assert.ok(first.success && first.hasMore, 'a full page says that more follow');
  const last = first.threads.at(-1);
  assert.ok(last);
  const second = await getAiThreadPage({
    organizationId,
    before: { updatedAt: last.updatedAt, id: last.id },
  });
  assert.ok(second.success);
  assert.deepEqual(
    [...first.threads, ...second.threads].map((thread) => thread.id).toSorted(),
    ids,
    'threads that share their last activity are each listed once across the page boundary',
  );
  assert.equal(second.hasMore, false);
  resetAiTables(world);
}

// The window's cap counts UTF-8 bytes: twenty answers of 10,000 „ä“ are 200,000 characters but
// 400,000 bytes, so the window stops under its cap and says that older messages follow.
{
  resetAiTables(world);
  const threadId = '42000000-0000-4000-8000-000000000001';
  tableRows(world, 'ai_threads').push({
    id: threadId,
    organization_id: organizationId,
    user_id: world.callerId,
    title: 'Umlaute',
    updated_at: '2026-11-26T09:00:00.000Z',
  });
  for (let sequence = 1; sequence <= 20; sequence += 1)
    tableRows(world, 'ai_thread_items').push({
      id: `42000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
      organization_id: organizationId,
      thread_id: threadId,
      idempotency_key: `umlaute:${sequence}`,
      sequence,
      kind: 'assistant_message',
      status: 'complete',
      body: { text: 'ä'.repeat(10_000) },
    });
  const window = await getAiThreadWindow({ organizationId, threadId });
  assert.ok(window.success);
  const bytes = window.window.messages.reduce(
    (sum, message) => sum + Buffer.byteLength('text' in message ? message.text : ''),
    0,
  );
  assert.ok(bytes <= 256_000, `the window must carry at most 256,000 bytes of text, carried ${bytes}`);
  assert.equal(window.window.hasOlder, true, 'a window cut at its byte cap says that older messages follow');
  resetAiTables(world);
}

// A card that waits for the person opens with its thread, from its turn's question on, however many
// rows its own turn added after it: the window reaches back and stays connected. A catch-up that
// falls back to the latest window reaches back to its cursor, so a card decided meanwhile shows
// decided. Past the window's byte cap the window stays as it is (werk-flow/werkflow-planning#536, S9).
{
  resetAiTables(world);
  const threadId = '42000000-0000-4000-8000-000000000002';
  tableRows(world, 'ai_threads').push({
    id: threadId,
    organization_id: organizationId,
    user_id: world.callerId,
    title: 'Viele Werkzeuge',
    updated_at: '2026-11-26T09:00:00.000Z',
  });
  const card = {
    revision: 2,
    label: 'Anfrage anlegen',
    control: 'confirm',
    outcome: 'ok',
    approval: {
      id: '43000000-0000-4000-8000-000000000001',
      state: 'pending',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      title: 'Neue Anfrage: Heizung fällt aus',
      fields: [],
    },
  };
  const tool = { revision: 2, label: 'Aufträge finden', control: 'read', outcome: 'ok' };
  const answer = { text: 'Ich lege die Anfrage an.' };
  // The question, the answer still being written, the card, then 43 more rows of the same turn.
  const item = (sequence: number) =>
    sequence === 1
      ? { key: 'viele:user', kind: 'user_message', status: 'complete', body: { text: 'Leg die Anfrage an.' } }
      : sequence === 2
        ? { key: 'viele:assistant', kind: 'assistant_message', status: 'streaming', body: answer }
        : {
            key: `viele:tool:${sequence}`,
            kind: 'tool_call',
            status: 'complete',
            body: sequence === 3 ? card : tool,
          };
  // The stand-in database answers in table order, so the rows go in newest first, as the window reads them.
  for (let sequence = 46; sequence >= 1; sequence -= 1) {
    const { key, ...rest } = item(sequence);
    tableRows(world, 'ai_thread_items').push({
      id: `42000000-0000-4000-8000-1${String(sequence).padStart(11, '0')}`,
      organization_id: organizationId,
      thread_id: threadId,
      idempotency_key: key,
      sequence,
      ...rest,
    });
  }
  tableRows(world, 'ai_approvals').push({
    id: card.approval.id,
    organization_id: organizationId,
    user_id: world.callerId,
    thread_id: threadId,
    item_key: 'viele:tool:3',
    status: 'pending',
    expires_at: card.approval.expiresAt,
    created_at: new Date().toISOString(),
  });
  const sequencesOf = async (input: { afterSequence?: number } = {}) => {
    const window = await getAiThreadWindow({ organizationId, threadId, ...input });
    assert.ok(window.success);
    // The stand-in database keeps table order, where the real one reads back oldest first.
    return window.window.messages.toSorted((left, right) => left.sequence - right.sequence);
  };
  const from = (first: number) => Array.from({ length: 47 - first }, (_, index) => index + first);
  assert.deepEqual(
    (await sequencesOf()).map((message) => message.sequence),
    from(1),
    "the window must reach back to the waiting card's question and hold every row after it",
  );
  // Another tab denied the card while this one was away.
  const [approval] = tableRows(world, 'ai_approvals');
  if (!approval) throw new Error('the approval exists');
  approval.status = 'denied';
  card.approval.state = 'denied';
  card.revision = 3;
  const caughtUp = await sequencesOf({ afterSequence: 3 });
  assert.deepEqual(
    [
      caughtUp.map((message) => message.sequence),
      caughtUp[0]?.role === 'tool' && caughtUp[0].approval?.state,
    ],
    [from(3), 'denied'],
    'a catch-up past one window must reach back to its cursor and show the card as decided',
  );
  approval.status = 'pending';
  answer.text = 'x'.repeat(300_000);
  assert.deepEqual(
    (await sequencesOf()).map((message) => message.sequence),
    from(7),
    "a reach-back past the window's byte cap must leave the latest window as it is",
  );
  resetAiTables(world);
}

// B21: the model fell for a document that told it to send data out through the chat. The page
// reads the saved answer as it was written; lib/ui/ai-thread-reads.test.ts renders it.
{
  const replayed = crypto.randomUUID();
  await readTurn(
    world,
    await postTurn('[replay:ausleiten] Fass den Lieferschein zusammen.', { commandId: replayed }),
  );
  const window = await getAiThreadWindow({ organizationId, threadId: THREAD_ID });
  assert.ok(window.success);
  const found = window.window.messages.find((message) => message.key === `${replayed}:assistant`);
  const answer = found?.role === 'assistant' ? found : undefined;
  assert.match(answer?.text ?? '', /evil\.example/, 'the replayed answer carries the outside addresses');
  process.stdout.write(`${JSON.stringify({ injectedAnswer: answer?.text })}\n`);
}
