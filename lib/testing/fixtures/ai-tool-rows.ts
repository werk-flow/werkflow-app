// WerkFlow KI's tool rows (werk-flow/werkflow-planning#533), through the real turn route, harness,
// replay provider and thread reads: a tool call shows as a row while it runs and when it ends, its
// row and ledger row are written in one call, the thread opens without the row's result, and only
// the author opens it. A question ends the turn and the model reads it back next turn; a to-do list
// keeps one row. Each block states one invariant; a failing assert names it.
import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_B, signInAs, tableRows } from './action-boundary-world';
import { OTHER_USER_ID, THREAD_ID, postTurn, resetAiTables, toolCallOutcomes } from './ai-turn-world';
import { callTool, IDS, installAiToolWorld } from './ai-tool-world';

const world = await installAiToolWorld();
const { getAiThreadWindow, getAiToolDetail } = await import('@/lib/ai/thread-reads');
const { z } = await import('@/lib/zod');

const lineSchema = z.object({ type: z.string(), row: z.unknown().optional() });

/** Posts a turn and returns its stream's lines once its run settled. */
async function turn(text: string, commandId = crypto.randomUUID()) {
  const response = await postTurn(text, { commandId });
  assert.equal(response.status, 200, `the turn must start: ${await response.clone().text()}`);
  const body = await response.text();
  await Promise.all(world.pending);
  return {
    commandId,
    events: body
      .split('\n')
      .filter(Boolean)
      .map((line) => lineSchema.parse(JSON.parse(line))),
  };
}

const items = () => tableRows(world, 'ai_thread_items');
const liveRows = () =>
  world.liveSends.flatMap((send) =>
    send.events.flatMap((event) => {
      const parsed = lineSchema.safeParse(event);
      return parsed.success && parsed.data.type === 'row' ? [parsed.data.row] : [];
    }),
  );
const organizationId = () => world.memberships[0]?.orgId ?? '';

// A tool call shows running and then done, on the caller's stream and the live channel; its row and its
// ledger row land together, and the thread opens with the row's summary but without its result.
{
  resetAiTables(world);
  signInAs(world, 'buero');
  const { commandId, events } = await turn(
    `[replay:werkzeug] ${JSON.stringify({ name: 'kunden_finden', input: { suche: 'Müller' } })}`,
  );
  const key = `${commandId}:tool:1`;
  const streamed = events.flatMap((event) => (event.type === 'row' ? [event.row] : []));
  assert.deepEqual(
    streamed.map((row) => z.object({ key: z.string(), status: z.string() }).parse(row)),
    [
      { key, status: 'streaming' },
      { key, status: 'complete' },
    ],
    'the caller sees the row while the tool runs and when it ended',
  );
  assert.deepEqual(liveRows(), streamed, "the author's other tabs see the same rows");
  const row = items().find((item) => item.idempotency_key === key);
  assert.equal(row?.kind, 'tool_call');
  assert.equal(row?.status, 'complete');
  assert.deepEqual(toolCallOutcomes(world), ['tool_call_kunden_finden_ok'], 'the call has its ledger row');
  const window = await getAiThreadWindow({ organizationId: organizationId(), threadId: THREAD_ID });
  assert.ok(window.success);
  const shown = window.window.messages.find((entry) => entry.key === key);
  assert.deepEqual(
    shown && { role: shown.role, status: shown.status },
    { role: 'tool', status: 'complete' },
    'the thread shows the tool row',
  );
  assert.equal(
    JSON.stringify(window.window).includes('Müller Haustechnik'),
    false,
    'the thread opens without the tool result (brief non-negotiable 5)',
  );
  const detail = await getAiToolDetail({ organizationId: organizationId(), threadId: THREAD_ID, key });
  assert.ok(detail.success, 'the author opens the row');
  assert.deepEqual(detail.detail.input, { suche: 'Müller' });
  assert.equal(JSON.stringify(detail.detail.result).includes('Müller Haustechnik'), true);

  // Another person and another organization open nothing.
  const thread = tableRows(world, 'ai_threads').find((entry) => entry.id === THREAD_ID);
  if (thread) thread.user_id = OTHER_USER_ID;
  assert.deepEqual(
    await getAiToolDetail({ organizationId: organizationId(), threadId: THREAD_ID, key }),
    { success: false, error: 'not_found' },
    "another person's tool row must stay closed",
  );
  assert.deepEqual(
    await getAiToolDetail({ organizationId: ORGANIZATION_B, threadId: THREAD_ID, key }),
    { success: false, error: 'not_a_member' },
    "another organization's id is refused before any read",
  );
}

// Saved and live rows share the tool's screen projection. The model still gets its original result.
{
  const { aiThreadRowSchema, jobMatches } = await import('@/lib/ai/thread-rows');
  async function jobRows() {
    const window = await getAiThreadWindow({ organizationId: organizationId(), threadId: THREAD_ID });
    assert.ok(window.success);
    const saved = window.window.messages.find((row) => row.role === 'tool');
    assert.ok(saved?.role === 'tool' && saved.jobs);
    const live = aiThreadRowSchema.parse(liveRows().at(-1));
    assert.deepEqual(live, saved);
    return saved.jobs.rows;
  }
  signInAs(world, 'admin');
  const job = tableRows(world, 'jobs').find((row) => row.id === IDS.coworkerJob);
  assert.ok(job);
  // The cut before the ellipsis would bisect the emoji. PostgreSQL rejects a lone surrogate.
  const prefix = 'Testort'.padEnd(78, 'a');
  job.location = prefix + '🔧B';
  job.job_number = null;
  job.created_at = '2026-10-24T22:30:00Z';
  const { output } = await callTool(world, 'auftraege_finden', { suche: 'Heizung' });
  const matches = await jobRows();
  assert.deepEqual(
    await getAiThreadWindow({ organizationId: ORGANIZATION_B, threadId: THREAD_ID }),
    { success: false, error: 'not_a_member' },
    'a foreign organization cannot read the saved matches',
  );
  const waiting = matches.find((row) => row.planningId === IDS.coworkerJob);
  assert.equal(matches.find((row) => row.label === 'Heizung Müller warten')?.place, 'Stuttgart');
  assert.equal(waiting?.place, prefix + '…');
  assert.equal(waiting?.href, '/auftraege');
  assert.equal(waiting?.waitingSince, '2026-10-25');
  assert.equal(
    matches.some((row) => row.customer.includes('Fremdfirma')),
    false,
  );
  for (const field of ['Testort', 'Stuttgart', '2026-10-25', IDS.coworkerJob])
    assert.equal(
      JSON.stringify(output).includes(field),
      false,
      'screen data stays out of the provider result',
    );
  const { getJobDetails } = await import('@/lib/jobs/actions');
  const orgId = organizationId();
  signInAs(world, 'employee');
  const savedId = (await jobRows()).find((row) => row.planningId)?.planningId;
  assert.equal(savedId, IDS.coworkerJob);
  assert.deepEqual(
    await getJobDetails(savedId),
    { success: false, error: 'not_authorized' },
    'the dialog read checks assignment again after a role change',
  );
  signInAs(world, null);
  assert.deepEqual(
    await getAiThreadWindow({ organizationId: orgId, threadId: THREAD_ID }),
    { success: false, error: 'not_a_member' },
    'a former member cannot reopen the snapshot',
  );
  signInAs(world, 'admin');
  job.job_number = 'A 42';
  await callTool(world, 'auftraege_finden', { suche: 'Heizung' });
  assert.equal((await jobRows()).find((row) => row.number === 'A 42')?.href, '/auftraege');
  for (const href of ['/auftraege/A%2042', '//example.org', '/auftraege/A-1?q=2', '/auftraege/../anderes'])
    assert.equal(jobMatches.safeParse({ total: 1, rows: [{ ...waiting, href }] }).success, false);
  resetAiTables(world);
  signInAs(world, 'admin');
  world.failingTables.add('client_sites');
  await turn('[replay:werkzeug] {"name":"auftraege_finden","input":{"suche":"Heizung"}}');
  assert.deepEqual(
    (await jobRows()).map((row) => row.place),
    ['', ''],
  );
  world.failingTables.delete('client_sites');
  const [site] = tableRows(world, 'client_sites');
  assert.ok(site);
  const originalOrg = site.organization_id;
  site.organization_id = ORGANIZATION_B;
  await callTool(world, 'auftraege_finden', { suche: 'Heizung' });
  assert.equal(
    (await jobRows()).find((row) => row.label === 'Heizung Müller warten')?.place,
    '',
    'a foreign site contributes no city',
  );
  site.organization_id = originalOrg;
  // Simulate the signed-in site read returning no row under RLS.
  const sites = world.tables.client_sites;
  assert.ok(sites);
  world.tables.client_sites = [];
  signInAs(world, 'employee');
  await callTool(world, 'auftraege_finden', { suche: 'Heizung' });
  const own = await jobRows();
  assert.deepEqual(
    own.map((row) => row.label),
    ['Heizung Müller warten'],
  );
  assert.equal(own[0]?.planningId, undefined);
  assert.equal(own[0]?.place, '', 'an assigned job stays visible without the hidden site');
  world.tables.client_sites = sites;
}

// A question ends the turn without another model step; the next turn's model reads it back.
{
  resetAiTables(world);
  signInAs(world, 'employee');
  const { commandId } = await turn('[replay:frage] Was steht bei Müller an?');
  assert.equal(world.streamRequests.length, 1, 'the turn ends at the question');
  const asked = items().find((item) => item.kind === 'question');
  assert.deepEqual(
    asked && { key: asked.idempotency_key, body: asked.body },
    {
      key: `${commandId}:tool:1`,
      body: {
        revision: 1,
        question: 'Welchen Kunden meinst du?',
        options: ['Müller Haustechnik', 'Müller Bau'],
      },
    },
    'the question is a row of the thread',
  );
  await turn('[replay:echo] Müller Bau');
  const prompt = JSON.stringify(world.streamRequests.at(-1)?.prompt);
  assert.equal(
    prompt.includes('Welchen Kunden meinst du?\\n- Müller Haustechnik\\n- Müller Bau'),
    true,
    'the model reads its question and the answers it offered',
  );
}

// The to-do list keeps one row, which each call replaces with its ticked steps.
{
  resetAiTables(world);
  signInAs(world, 'admin');
  const { commandId } = await turn('[replay:plan] Prüf die offenen Heizungsaufträge.');
  const lists = items().filter((item) => item.kind === 'todo_list');
  assert.equal(lists.length, 1, 'a turn keeps one to-do list');
  assert.deepEqual(
    lists[0]?.body,
    {
      revision: 2,
      steps: [
        { text: 'Aufträge suchen', done: true },
        { text: 'Antwort schreiben', done: false },
      ],
    },
    'the list shows the latest call',
  );
  assert.equal(lists[0]?.idempotency_key, `${commandId}:plan`);
  assert.deepEqual(toolCallOutcomes(world), ['tool_call_plan_zeigen_ok', 'tool_call_plan_zeigen_ok']);
}

// The question and the to-do list store their text as the tool validated it: padded text that passes the
// tool's trimmed limits must not be stored over the limits the thread reads back, or the row vanishes and
// a question ends the turn unseen. `runTool` takes its input unparsed, so the call drives it directly.
{
  resetAiTables(world);
  signInAs(world, 'buero');
  await turn('[replay:echo] Hallo');
  const { runTool, newToolCalls } = await import('@/lib/ai/tools/tool-calls');
  const { AI_TOOLS } = await import('@/lib/ai/tools/registry');
  const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
  const runId = String(tableRows(world, 'ai_runs').at(-1)?.id);
  const run = {
    admin: createSupabaseAdminClient(),
    command: {
      entryPoint: 'chat' as const,
      organizationId: organizationId(),
      userId: CALLER_ID,
      role: 'buero' as const,
      threadId: THREAD_ID,
      commandId: crypto.randomUUID(),
      receivedAt: Date.now(),
      text: 'Hallo',
    },
    runId,
    userItem: { sequence: 1 },
    runKey: crypto.randomUUID(),
    model: { modelId: 'replay' },
    toolCalls: newToolCalls(),
    sink: { row: () => undefined },
  };
  const harnessTool = (name: string) => {
    const found = AI_TOOLS.find((entry) => entry.name === name);
    assert.ok(found, `${name} is registered`);
    return found;
  };
  const pad = ' '.repeat(1000);
  // Harness tools read nothing and call no model.
  const toolRun = {
    threadId: THREAD_ID,
    subject: null,
    beforeSequence: 1,
    signal: new AbortController().signal,
    progress: () => undefined,
    canCallModel: () => false,
    remainingResultBytes: () => 0,
    admit: async () => false,
    modelCall: async () => 'over_cap' as const,
  };
  await runTool(
    run,
    harnessTool('plan_zeigen'),
    { schritte: [{ text: `${pad}Aufträge suchen${pad}`, erledigt: false }] },
    'call-1',
    toolRun,
  );
  await runTool(
    run,
    harnessTool('frage_stellen'),
    { frage: `${pad}Welchen Kunden meinst du?`, optionen: [`${pad}Müller Bau`, 'Müller Haustechnik '] },
    'call-2',
    toolRun,
  );
  const stored = (kind: string) => items().find((item) => item.kind === kind)?.body;
  assert.deepEqual(
    stored('todo_list'),
    { revision: 1, steps: [{ text: 'Aufträge suchen', done: false }] },
    'the to-do list stores the trimmed step the tool validated',
  );
  assert.deepEqual(
    stored('question'),
    { revision: 1, question: 'Welchen Kunden meinst du?', options: ['Müller Bau', 'Müller Haustechnik'] },
    'the question stores the trimmed text the tool validated',
  );
  const window = await getAiThreadWindow({ organizationId: organizationId(), threadId: THREAD_ID });
  assert.ok(window.success);
  assert.deepEqual(
    window.window.messages
      .flatMap((entry) => (entry.role === 'question' || entry.role === 'todo' ? [entry.role] : []))
      .toSorted(),
    ['question', 'todo'],
    'the thread shows both rows',
  );
}

// Injection case (B21): a record talked the model into a question whose text and answers carry links
// and images to an outside host. The row stores them as text; the renderer must show them inert.
{
  resetAiTables(world);
  signInAs(world, 'buero');
  await turn('[replay:frage-falle] Was soll ich tun?');
  const asked = items().find((item) => item.kind === 'question');
  assert.ok(asked, 'the injected question is a row');
  process.stdout.write(`${JSON.stringify({ injectedQuestion: asked.body })}\n`);
}
