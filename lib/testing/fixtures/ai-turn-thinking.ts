// WerkFlow KI's thinking across model steps (werk-flow/werkflow-planning#927), through the real turn
// route, harness, AI SDK and replay provider. The replay binds each thinking block to its request and
// refuses a follow-up that changed it, its tools or its earlier messages, as Anthropic does. Each block
// states one invariant; a failing assert names it.
import assert from 'node:assert/strict';
import { installInMemoryBucket } from './in-memory-bucket';
import { signInAs } from './action-boundary-world';
import { postTurn, readTurn, resetAiTables, toolCallOutcomes } from './ai-turn-world';
import { installAiToolWorld, offeredTools } from './ai-tool-world';
import { attachFile, chatRequests } from './lieferscheine';
import { lieferscheinPdf } from './lieferschein-files';

const bucket = installInMemoryBucket();
const world = await installAiToolWorld();
const { createReplayModel } = await import('@/lib/ai/replay');

/** Posts one `[replay:denken-werkzeug]` turn as `buero` that asks for `request`, with a clean Lieferschein attached. */
async function readLieferschein(request: object) {
  resetAiTables(world);
  signInAs(world, 'buero');
  world.tables.ai_thread_files = [];
  attachFile(world, bucket, { body: lieferscheinPdf('sauber'), mimeType: 'application/pdf', pages: 1 });
  return readTurn(world, await postTurn(`[replay:denken-werkzeug] ${JSON.stringify(request)}`));
}

type ModelRequest = (typeof world.streamRequests)[number];
type AssistantPart = Extract<ModelRequest['prompt'][number], { role: 'assistant' }>['content'][number];
type ThinkingPart = Extract<AssistantPart, { type: 'reasoning' }>;
/** The thinking blocks a request sends back. */
const thinkingParts = (request: ModelRequest | undefined): ThinkingPart[] =>
  (request?.prompt ?? []).flatMap((message) =>
    message.role === 'assistant'
      ? message.content.flatMap((part) => (part.type === 'reasoning' ? [part] : []))
      : [],
  );
/** The request with each thinking block it sends back changed, or left out for null. */
function withThinking(
  request: ModelRequest,
  change: (part: ThinkingPart) => ThinkingPart | null,
): ModelRequest {
  return {
    ...request,
    prompt: request.prompt.map((message) =>
      message.role === 'assistant'
        ? {
            ...message,
            content: message.content.flatMap((part): AssistantPart[] => {
              if (part.type !== 'reasoning') return [part];
              const changed = change(part);
              return changed ? [changed] : [];
            }),
          }
        : message,
    ),
  };
}
/** Whether Anthropic, as the replay checks for it, takes the request. */
const verdict = (request: ModelRequest) =>
  createReplayModel('claude-haiku-5-5')
    .doStream(request)
    .then(
      () => 'taken',
      () => 'refused',
    );

// A step that thinks before a tool call sends that thinking back unchanged, its signature and redacted
// data included; the replay refuses a follow-up that changes what a block is bound to, as Anthropic does,
// and takes one that leaves the thinking out (werk-flow/werkflow-planning#927).
{
  resetAiTables(world);
  signInAs(world, 'buero');
  const plan = {
    name: 'plan_zeigen',
    input: { schritte: [{ text: 'Lieferschein lesen', erledigt: false }] },
  };
  const events = await readTurn(world, await postTurn(`[replay:denken-werkzeug] ${JSON.stringify(plan)}`));
  assert.deepEqual(
    events.at(-1),
    { type: 'end', status: 'complete' },
    'a turn that thought before an untainted tool call must take its next step',
  );
  const [first, followUp] = chatRequests(world);
  assert.ok(first && followUp, 'the turn must take a second step');
  assert.deepEqual(offeredTools(followUp), offeredTools(first), 'an untainted turn keeps its tools');
  assert.deepEqual(
    thinkingParts(followUp).map((part) => Object.keys(part.providerOptions?.anthropic ?? {})),
    [['signature'], ['redactedData']],
    'the next step must send the thinking back with its signature and redacted data',
  );
  assert.equal(await verdict(followUp), 'taken');
  assert.equal(
    await verdict(withThinking(followUp, (part) => ({ ...part, providerOptions: {} }))),
    'taken',
    'a thinking block without its signature is taken: the Anthropic adapter leaves it out of the request',
  );
  assert.equal(
    await verdict(
      withThinking(followUp, (part) => {
        const signature = part.providerOptions?.anthropic?.signature;
        return typeof signature === 'string'
          ? { ...part, providerOptions: { anthropic: { redactedData: signature } } }
          : part;
      }),
    ),
    'refused',
    'a thinking block sent back as a redacted one must be refused',
  );
  assert.equal(
    await verdict(withThinking(followUp, (part) => ({ ...part, text: 'Anders gedacht.' }))),
    'refused',
    'a changed thinking block must be refused',
  );
  assert.equal(
    await verdict({ ...followUp, tools: (followUp.tools ?? []).slice(1) }),
    'refused',
    'a thinking block sent back with other tools must be refused',
  );
  assert.equal(
    await verdict(withThinking(followUp, () => null)),
    'taken',
    'a request without thinking is taken',
  );
}

// A turn that thinks before it reads a Lieferschein takes its next step (werk-flow/werkflow-planning#927).
// The read taints the turn, so the next step offers no memory write (B10). Anthropic binds each thinking
// block to the tools before it, so the turn sends its earlier thinking back no more.
{
  const events = await readLieferschein({ name: 'lieferschein_lesen', input: { datei: 1 } });
  assert.deepEqual(
    events.at(-1),
    { type: 'end', status: 'complete' },
    'a turn that thought before a tainting read must take its next step: its follow-up may send no thinking block the changed tools invalidated',
  );
  const [first, second] = chatRequests(world);
  assert.ok(
    offeredTools(first).includes('merken') && !offeredTools(second).includes('merken'),
    'the read must taint the turn and remove its memory write (B10)',
  );
  assert.deepEqual(
    thinkingParts(second),
    [],
    'a step after the tools changed sends no earlier thinking back',
  );
  assert.deepEqual(toolCallOutcomes(world), ['tool_call_lieferschein_lesen_ok']);
}

// The input cap measures the request as it is sent: thinking a tainted step leaves out does not count (B13).
{
  // About 48,000 bytes of thinking before the read: more than the next step's input cap holds.
  const events = await readLieferschein({ name: 'lieferschein_lesen', input: { datei: 1 }, denken: 48_000 });
  assert.deepEqual(
    events.at(-1),
    { type: 'end', status: 'complete' },
    'the input cap must count only what the request sends: a step that leaves out long thinking is not too large',
  );
  assert.equal(chatRequests(world).length, 2, 'the turn must take its second step');
}
