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
const { getAiThreadOpening, getAiThreadPage, getAiThreadWindow } = await import('@/lib/ai/thread-reads');

// The caller's thread opens with both messages, oldest first, under the keys the live turn uses.
const commandId = crypto.randomUUID();
await readTurn(world, await postTurn('Wie entlüfte ich einen Heizkörper?', { commandId }));
{
  const window = await getAiThreadOpening({ organizationId, threadId: THREAD_ID });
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
  // A chat opened by its address, beyond the history the list has read, keeps its title and start.
  assert.deepEqual(
    window.thread,
    { id: THREAD_ID, title: page.threads[0]?.title, createdAt: page.threads[0]?.createdAt },
    'the window names its thread as the list does',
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

// A thread waits for its author only on their own approval that is pending and not expired; the row
// previews its newest message that has more than white space and Markdown marks, without Markdown.
{
  const previewed = '40000000-0000-4000-8000-000000000003';
  // The stand-in database keeps the seeded embed in table order, newest first as the read orders it.
  tableRows(world, 'ai_threads').push({
    id: previewed,
    organization_id: organizationId,
    user_id: world.callerId,
    title: 'Wartung Müller',
    updated_at: '2026-11-26T08:00:00.000Z',
    ai_thread_items: [
      { kind: 'assistant_message', body: { text: '** **' } },
      { kind: 'assistant_message', body: { text: '> `# ~~ ~~`' } },
      { kind: 'assistant_message', body: { text: '\n\n' } },
      { kind: 'assistant_message', body: { text: '' } },
      { kind: 'tool_call', body: { label: 'Aufträge finden' } },
      { kind: 'assistant_message', body: { text: 'Die **Wartung** ist für Freitag geplant.' } },
    ],
  });
  const approval = (id: string, threadId: string, fields: Record<string, unknown>) =>
    tableRows(world, 'ai_approvals').push({
      id,
      organization_id: organizationId,
      user_id: world.callerId,
      thread_id: threadId,
      item_key: `${id}:tool:1`,
      status: 'pending',
      expires_at: '2099-01-01T00:00:00.000Z',
      created_at: '2026-11-26T09:00:00.000Z',
      ...fields,
    });
  // A message without letters keeps its line when the preview keeps it: an emoji answer is not skipped.
  const emoji = '40000000-0000-4000-8000-000000000004';
  tableRows(world, 'ai_threads').push({
    id: emoji,
    organization_id: organizationId,
    user_id: world.callerId,
    title: 'Danke',
    updated_at: '2026-11-25T08:00:00.000Z',
    ai_thread_items: [
      { kind: 'user_message', body: { text: '👍' } },
      { kind: 'user_message', body: { text: 'Hallo' } },
    ],
  });
  approval('44000000-0000-4000-8000-000000000001', previewed, { user_id: OTHER_USER_ID });
  approval('44000000-0000-4000-8000-000000000002', previewed, { expires_at: '2026-01-01T00:00:00.000Z' });
  approval('44000000-0000-4000-8000-000000000003', previewed, { status: 'approved' });
  approval('44000000-0000-4000-8000-000000000004', THREAD_ID, {});
  const page = await getAiThreadPage({ organizationId });
  assert.ok(page.success);
  assert.deepEqual(
    page.threads
      .filter((thread) => thread.id === THREAD_ID || thread.id === previewed)
      .map((thread) => [thread.id, thread.waiting]),
    [
      [
        THREAD_ID,
        [{ key: '44000000-0000-4000-8000-000000000004:tool:1', expiresAt: '2099-01-01T00:00:00.000Z' }],
      ],
      [previewed, []],
    ],
    "a thread waits only on its author's own pending approval that has not expired",
  );
  assert.equal(
    page.threads.find((thread) => thread.id === previewed)?.preview,
    'Die Wartung ist für Freitag geplant.',
    'the row previews the newest message with words, without Markdown',
  );
  assert.equal(
    page.threads.find((thread) => thread.id === emoji)?.preview,
    '👍',
    'the row previews the newest message the preview keeps, an emoji too',
  );
  tableRows(world, 'ai_approvals').length = 0;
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
// decided. A reach that passes the window's byte cap together with the window is left out, and an
// older waiting turn that does not fit leaves the newer one its reach (werk-flow/werkflow-planning#536, S9).
{
  const threadId = '42000000-0000-4000-8000-000000000002';
  const expiresAt = '2099-01-01T00:00:00.000Z';
  type Seed = { key: string; kind: string; status: string; body: Record<string, unknown> };
  const card = (command: string, id: string): Seed => ({
    key: `${command}:tool:1`,
    kind: 'tool_call',
    status: 'complete',
    body: {
      revision: 2,
      label: 'Anfrage anlegen',
      control: 'confirm',
      outcome: 'ok',
      approval: { id, state: 'pending', expiresAt, title: 'Neue Anfrage: Heizung fällt aus', fields: [] },
    },
  });
  const question = (command: string): Seed => ({
    key: `${command}:user`,
    kind: 'user_message',
    status: 'complete',
    body: { text: 'Leg die Anfrage an.' },
  });
  const tools = (command: string, count: number, note = ''): Seed[] =>
    Array.from({ length: count }, (_, index) => ({
      key: `${command}:tool:${index + 2}`,
      kind: 'tool_call',
      status: 'complete',
      body: { revision: 2, label: 'Aufträge finden', control: 'read', outcome: 'ok', note },
    }));
  /** A fresh thread holding the entries from sequence 1 on, and an approval for each card. */
  const seed = (entries: Seed[]) => {
    resetAiTables(world);
    tableRows(world, 'ai_threads').push({
      id: threadId,
      organization_id: organizationId,
      user_id: world.callerId,
      title: 'Viele Werkzeuge',
      updated_at: '2026-11-26T09:00:00.000Z',
    });
    // The stand-in database answers in table order, so the rows go in newest first, as the window reads them.
    for (const [index, entry] of entries.entries().toArray().toReversed())
      tableRows(world, 'ai_thread_items').push({
        id: `42000000-0000-4000-8000-1${String(index + 1).padStart(11, '0')}`,
        organization_id: organizationId,
        thread_id: threadId,
        idempotency_key: entry.key,
        sequence: index + 1,
        kind: entry.kind,
        status: entry.status,
        body: entry.body,
      });
    for (const entry of entries)
      if (entry.body.approval)
        tableRows(world, 'ai_approvals').push({
          id: `43000000-0000-4000-8000-0000000000${String(tableRows(world, 'ai_approvals').length + 1).padStart(2, '0')}`,
          organization_id: organizationId,
          user_id: world.callerId,
          thread_id: threadId,
          item_key: entry.key,
          status: 'pending',
          expires_at: expiresAt,
          created_at: '2026-11-26T09:00:00.000Z',
        });
  };
  const read = async (input: { afterSequence?: number } = {}) => {
    const window = await getAiThreadWindow({ organizationId, threadId, ...input });
    assert.ok(window.success);
    // The stand-in database keeps table order, where the real one reads back oldest first.
    return window.window.messages.toSorted((left, right) => left.sequence - right.sequence);
  };
  const sequences = async (input: { afterSequence?: number } = {}) =>
    (await read(input)).map((message) => message.sequence);
  const range = (first: number, last: number) =>
    Array.from({ length: last - first + 1 }, (_, index) => index + first);
  const answer = (text: string): Seed => ({
    key: 'viele:assistant',
    kind: 'assistant_message',
    status: 'streaming',
    body: { text },
  });

  // The question, the answer still being written, the card, then 43 more rows of the same turn.
  seed([question('viele'), answer('Ich lege die Anfrage an.'), card('viele', 'a'), ...tools('viele', 43)]);
  assert.deepEqual(
    await sequences(),
    range(1, 46),
    "the window must reach back to the waiting card's question and hold every row after it",
  );
  // Another tab denied the card while this one was away.
  const [approval] = tableRows(world, 'ai_approvals');
  const cardRow = tableRows(world, 'ai_thread_items').find((row) => row.idempotency_key === 'viele:tool:1');
  if (!approval || !cardRow) throw new Error('the card and its approval exist');
  approval.status = 'denied';
  cardRow.body = {
    ...card('viele', 'a').body,
    revision: 3,
    approval: { id: 'a', state: 'denied', expiresAt, title: 'Neue Anfrage: Heizung fällt aus', fields: [] },
  };
  const caughtUp = await read({ afterSequence: 3 });
  assert.deepEqual(
    [
      caughtUp.map((message) => message.sequence),
      caughtUp[0]?.role === 'tool' && caughtUp[0].approval?.state,
    ],
    [range(3, 46), 'denied'],
    'a catch-up past one window must reach back to its cursor and show the card as decided',
  );

  // Each part fits the byte cap alone: a 40 KB answer below the window, 40 rows of 6 KB in it.
  seed([
    question('viele'),
    answer('x'.repeat(40_000)),
    card('viele', 'a'),
    ...tools('viele', 43, 'x'.repeat(6_000)),
  ]);
  assert.deepEqual(
    await sequences(),
    range(7, 46),
    "a reach-back that passes the window's byte cap together with the window must leave the window as it is",
  );

  // An older waiting turn with 275 KB after its card, then a newer one whose turn fits.
  seed([
    question('alt'),
    card('alt', 'a'),
    ...tools('alt', 5, 'x'.repeat(55_000)),
    question('neu'),
    card('neu', 'b'),
    ...tools('neu', 43),
  ]);
  assert.deepEqual(
    await sequences(),
    range(8, 52),
    'an older waiting turn that does not fit must leave the newer waiting turn its reach',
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
