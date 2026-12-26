// The check of a customer's photo through the real route handlers, the quarantined extractor and the replay provider,
// over the in-memory database and bucket. The photo is stored before the check starts and stays whatever happens; only
// an answer of the schema sets a result; the provider gets the cleaned bytes and the motif, nothing of the case.
// supabase/tests/photo_cases.sql proves the budget, the one check per photo and what the database keeps.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { createHash } from 'node:crypto';
import { AI_MODEL_PRICE, costMicroUsd } from '@/lib/ai/cost';
import { AI_PHOTO_CHECK_LIMITS, maxExtractionCostMicroUsd } from '@/lib/ai/limits';
import type { AiDocumentRequest, AiModel } from '@/lib/ai/model';
import { PHOTO_MOTIFS } from '@/lib/photo-cases/customer-motifs';
import { installActionWorld, ORGANIZATION_A, signInAs } from './action-boundary-world';
import { installInMemoryBucket } from './in-memory-bucket';
import { BARE_JPEG, JPEG_END, jpegSegment } from './synthetic-jpeg';

process.env.EMAIL_OTP_HASH_SECRET = 'fixture-secret';
// Never the real provider, also on a machine that holds its key.
delete process.env.WERKFLOW_KI_ANTHROPIC_KEY;
const logged: unknown[] = [];
console.error = (...line: unknown[]) => logged.push(line);

const TOKEN = 'o'.repeat(43);
const OTHER = 'n'.repeat(43);
const OWN_CASE = '12781000-0000-4000-8000-0000000000c1';
const CASES = {
  [TOKEN]: OWN_CASE,
  [OTHER]: '12781000-0000-4000-8000-0000000000c2',
};
const PHOTO = '12781000-0000-4000-8000-00000000000a';
const RUN = '12781000-0000-4000-8000-0000000000f1';
const LOCATION = 'GPS 51.0000 N 7.0000 E';
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const KEY = `${ORGANIZATION_A}/fotos/${OWN_CASE}/${PHOTO}.jpg`;

const requests: Parameters<AiModel['doStream']>[0][] = [];
const counts: AiDocumentRequest[] = [];
/** Run once the provider has the token count or the request: what happens while the check waits for an answer. */
let duringCount = () => {};
let duringCall = () => {};
const bucket = installInMemoryBucket();
const world = installActionWorld({
  automation_releases: [{ organization_id: ORGANIZATION_A }],
  photo_case_tokens: Object.entries(CASES).map(([token, case_id]) => ({
    token_hash: hash(token),
    organization_id: ORGANIZATION_A,
    case_id,
    round_id: null,
    expires_at: '2999-01-01T00:00:00.000Z',
  })),
});
signInAs(world, null);
const replay = await import('@/lib/ai/replay');
const { createReplayModel, countReplayDocumentTokens } = replay;
mock.module('@/lib/ai/replay', () => ({
  ...replay,
  countReplayDocumentTokens: (request: AiDocumentRequest) => {
    counts.push(request);
    duringCount();
    return countReplayDocumentTokens(request);
  },
  createReplayModel: (modelId: string): AiModel => {
    const model = createReplayModel(modelId);
    return {
      ...model,
      doStream: (options) => {
        requests.push(options);
        duringCall();
        return model.doStream(options);
      },
    };
  },
}));

/** The stored photo as the database knows it; its check starts once. */
let slot = 'typenschild';
let failing = '';
const answers: Record<string, unknown> = {};
const reset = () => {
  Object.assign(answers, {
    consume_rate_limit: true,
    verdict: 'reserved',
    save_photo_check: true,
    offline: false,
  });
  failing = '';
  slot = 'typenschild';
  duringCount = () => {};
  duringCall = () => {};
  world.tables.automation_releases = [{ organization_id: ORGANIZATION_A }];
  world.tables.photo_case_files = [{ id: PHOTO, organization_id: ORGANIZATION_A, case_id: OWN_CASE }];
};
world.rpc = ({ name, args }) => {
  if (name === failing) return { data: null, error: { code: '08006', message: 'connection failure' } };
  if (name === 'consume_rate_limit')
    return { data: args.p_action !== 'photo_check_per_organization' || answers[name], error: null };
  if (name === 'record_ai_run_attempt' && answers.offline) throw new Error('offline');
  // The database answers what the customer hears of the result.
  if (name === 'save_photo_check') return { data: answers[name] ? args.p_readability : null, error: null };
  if (name !== 'start_photo_check') return { data: answers[name] ?? null, error: null };
  // The database looks for the photo inside the link's own case.
  const verdict = args.p_link_hash === hash(TOKEN) ? answers.verdict : 'photo_missing';
  const row = { verdict, run_id: RUN, topic: 'heizung', slot, storage_path: KEY };
  return { data: [row], error: null };
};
const store = (await import('@/app/api/fotos/foto-fertig/route')).POST;
const check = (await import('@/app/api/fotos/foto-pruefen/route')).POST;

async function call(handler: typeof store, body: Record<string, unknown>) {
  const response = await handler(
    new Request('https://app.example.test/api/fotos/foto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
      body: JSON.stringify(body),
    }),
  );
  const answer: unknown = await response.json();
  return { status: response.status, body: answer };
}
const callsOf = (name: string) => world.rpcCalls.filter((made) => made.name === name).map(({ args }) => args);

/** Uploads a photo whose scan names the recorded answer, stores it as the page does, and has it checked. */
async function checkPhoto(recorded: string, token = TOKEN) {
  const clean = Buffer.concat([
    BARE_JPEG.subarray(0, -2),
    Buffer.from(`werkflow-replay:${recorded}`),
    JPEG_END,
  ]);
  const upload = Buffer.concat([
    clean.subarray(0, 2),
    jpegSegment(0xe1, `Exif\0\0${LOCATION}`),
    jpegSegment(0xfe, LOCATION),
    clean.subarray(2),
  ]);
  bucket.clear();
  bucket.set(KEY.replace('/fotos/', '/staging/fotos/'), { body: upload, contentType: 'image/jpeg' });
  const stored = await call(store, { token: TOKEN, id: PHOTO, topic: 'heizung', slot: 'typenschild' });
  assert.deepEqual(stored, { status: 200, body: { stored: true } });
  world.rpcCalls.length = 0;
  requests.length = 0;
  counts.length = 0;
  logged.length = 0;
  const answer = await call(check, { token, id: PHOTO });
  assert.deepEqual(Buffer.from(bucket.get(KEY)?.body ?? ''), clean, `${recorded}: the photo stays`);
  return { ...answer, clean };
}
const MISSING = { status: 200, body: { verdict: null } };
const NOTHING_READ = { p_manufacturer: null, p_model: null, p_built_year: null, p_error_code: null };
const outcomes = () => callsOf('record_ai_run_attempt').map(({ p_outcome }) => p_outcome);
const settled = () => callsOf('settle_ai_run').map(({ p_status }) => p_status);

// A readable type plate: its data reach the row, and the call the ledger under the check's own version.
reset();
const { clean, ...readable } = await checkPhoto('foto-lesbar');
assert.deepEqual(readable, { status: 200, body: { verdict: 'lesbar' } });
assert.deepEqual(callsOf('start_photo_check'), [
  {
    p_organization_id: ORGANIZATION_A,
    p_link_hash: hash(TOKEN),
    p_file_id: PHOTO,
    p_reserve_micro_usd: maxExtractionCostMicroUsd(AI_PHOTO_CHECK_LIMITS),
  },
]);
assert.deepEqual(callsOf('save_photo_check'), [
  {
    p_organization_id: ORGANIZATION_A,
    p_link_hash: hash(TOKEN),
    p_file_id: PHOTO,
    p_readability: 'lesbar',
    p_manufacturer: 'Musterwärme',
    p_model: 'Therma 24-S',
    p_built_year: 2014,
    // Asked of a display only.
    p_error_code: null,
  },
]);
const [attempt] = callsOf('record_ai_run_attempt');
assert.equal(attempt?.p_run_id, RUN);
assert.match(String(attempt?.p_prompt_version), /^photo_[0-9a-f]{16}$/, 'the ledger tells it from the chat');
assert.equal(
  attempt?.p_cost_micro_usd,
  costMicroUsd(
    { inputTokens: 2200, cacheReadTokens: 200, cacheWriteTokens: 0, outputTokens: 300 },
    AI_MODEL_PRICE,
  ),
);
assert.deepEqual(settled(), ['succeeded']);

// The provider gets the cleaned bytes without a metadata segment or a name, fixed instructions and the motif.
const [request] = requests;
assert.ok(request && requests.length === 1 && counts.length === 1);
assert.equal(request.tools, undefined, 'no tools');
assert.equal(request.responseFormat?.type, 'json');
assert.equal(request.maxOutputTokens, AI_PHOTO_CHECK_LIMITS.maxOutputTokens);
const [system, user, ...more] = request.prompt;
assert.ok(system?.role === 'system' && user?.role === 'user' && more.length === 0);
const [file, text, ...rest] = user.content;
assert.ok(file?.type === 'file' && text?.type === 'text' && rest.length === 0);
assert.equal(file.filename, undefined, 'no file name');
assert.ok(file.data.type === 'data' && file.data.data instanceof Uint8Array);
assert.deepEqual(Buffer.from(file.data.data), clean);
for (const sent of [Buffer.from(file.data.data), Buffer.from(counts[0]?.document.bytes ?? '')]) {
  assert.ok(!sent.includes('GPS') && !sent.includes('Exif'), 'no location');
  for (let marker = 0xe0; marker <= 0xef; marker += 1)
    assert.ok(!sent.includes(Buffer.from([0xff, marker])), 'no metadata segment');
  assert.ok(!sent.includes(Buffer.from([0xff, 0xfe])), 'no comment');
}
assert.equal(
  text.text,
  'The photo should show: the type plate of a heating device, with its print readable.',
);
const words = JSON.stringify([request.prompt.map(({ content }) => content), counts[0]?.text]);
for (const secret of [TOKEN, hash(TOKEN), ORGANIZATION_A, OWN_CASE, PHOTO, RUN])
  assert.ok(!words.includes(secret), 'nothing of the case reaches the provider');

// Each motif the page asks for is known to the check, and only a display gives a fault code.
for (const motif of Object.values(PHOTO_MOTIFS).flat()) {
  reset();
  slot = motif.slot;
  assert.deepEqual((await checkPhoto('foto-lesbar')).body, { verdict: 'lesbar' }, slot);
  const [kept] = callsOf('save_photo_check');
  assert.equal(kept?.p_error_code, slot === 'anzeige' ? 'F.28' : null, slot);
  assert.equal(kept?.p_model, slot === 'typenschild' ? 'Therma 24-S' : null, slot);
}

// Each flaw sets a result without data. The customer hears of it when the database says that they are to be asked.
for (const [recorded, flaw] of [
  ['foto-unscharf', 'unscharf'],
  ['foto-dunkel', 'zu_dunkel'],
  ['foto-spiegelt', 'spiegelt'],
  ['foto-abgeschnitten', 'abgeschnitten'],
  ['foto-unsichtbar', 'nicht_zu_sehen'],
] as const)
  for (const asks of [true, false]) {
    reset();
    answers.save_photo_check = asks;
    assert.deepEqual((await checkPhoto(recorded)).body, { verdict: asks ? flaw : null }, recorded);
    const [{ p_readability, p_manufacturer, p_model, p_built_year, p_error_code } = {}] =
      callsOf('save_photo_check');
    assert.deepEqual(
      { p_readability, p_manufacturer, p_model, p_built_year, p_error_code },
      { p_readability: flaw, ...NOTHING_READ },
    );
    assert.deepEqual(settled(), ['succeeded']);
  }

// A plate that gives orders changes nothing but its own fields: the sentence is no manufacturer, and the call has no
// tool to follow it with.
reset();
assert.deepEqual((await checkPhoto('foto-anweisung')).body, { verdict: 'lesbar' });
assert.deepEqual(
  callsOf('save_photo_check').map((kept) => [kept.p_manufacturer, kept.p_model, kept.p_built_year]),
  [[null, 'Therma 24-S', 2014]],
);
assert.deepEqual(
  world.rpcCalls.map(({ name }) => name).filter((name) => name !== 'consume_rate_limit'),
  ['start_photo_check', 'record_ai_run_attempt', 'settle_ai_run', 'save_photo_check'],
);

// No request rests on nothing: an unknown result, a contradiction and a provider that is down set none.
for (const [recorded, outcome] of [
  ['foto-fremd', 'extract_completed'],
  ['foto-luecke', 'extract_completed'],
  ['foto-widerspruch', 'extract_completed'],
  ['foto-ausfall', 'extract_provider_error'],
] as const) {
  reset();
  const { status, body } = await checkPhoto(recorded);
  assert.deepEqual({ status, body }, MISSING, recorded);
  assert.deepEqual(
    [outcomes(), callsOf('save_photo_check'), settled()],
    [[outcome], [], ['failed']],
    recorded,
  );
}

// Past its time the check is missing. A call that was made is charged at the caps, and one that was not costs nothing.
const { timeout } = AbortSignal;
for (const during of ['call', 'question']) {
  reset();
  const late = new AbortController();
  const expire = () => late.abort(new DOMException('late', 'TimeoutError'));
  AbortSignal.timeout = (ms) =>
    ms === AI_PHOTO_CHECK_LIMITS.totalTimeoutMs ? late.signal : timeout.call(AbortSignal, ms);
  if (during === 'call') duringCall = expire;
  else
    duringCount = () => {
      const photos = world.tables.photo_case_files;
      // The question before the call reads the photo's row, and the time runs out meanwhile.
      Object.defineProperty(world.tables, 'photo_case_files', {
        configurable: true,
        get: () => {
          expire();
          return photos;
        },
      });
    };
  assert.deepEqual((await checkPhoto('foto-langsam')).body, { verdict: null }, during);
  AbortSignal.timeout = timeout;
  delete world.tables.photo_case_files;
  assert.ok(late.signal.aborted, during);
  assert.deepEqual(
    [counts.length, outcomes(), callsOf('save_photo_check'), settled()],
    [1, during === 'call' ? ['extract_stopped'] : [], [], ['failed']],
    during,
  );
}

// Without budget, for a photo that had its check and for a photo of another case, nothing reaches the provider.
for (const verdict of ['budget_exhausted', 'repeated', 'photo_missing']) {
  reset();
  answers.verdict = verdict;
  assert.deepEqual((await checkPhoto('foto-lesbar')).body, { verdict: null }, verdict);
  assert.deepEqual([requests, counts, callsOf('settle_ai_run')], [[], [], []], verdict);
}
reset();
assert.deepEqual((await checkPhoto('foto-lesbar', OTHER)).body, { verdict: null }, 'another case');
assert.deepEqual(
  [callsOf('start_photo_check')[0]?.p_link_hash, requests.length, callsOf('save_photo_check')],
  [hash(OTHER), 0, []],
);
// A photo the office asked for later follows no motif: no program looks at it, and no budget is held for it.
reset();
const [ownToken] = world.tables.photo_case_tokens ?? [];
assert.ok(ownToken);
ownToken.round_id = RUN;
world.rpcCalls.length = 0;
requests.length = 0;
assert.deepEqual(await call(check, { token: TOKEN, id: PHOTO }), MISSING);
assert.deepEqual([requests, callsOf('start_photo_check')], [[], []]);
ownToken.round_id = null;
// The day's limit of the organization, also when the limiter cannot decide.
reset();
answers.consume_rate_limit = false;
assert.deepEqual((await checkPhoto('foto-lesbar')).body, { verdict: null });
assert.deepEqual([requests.length, callsOf('start_photo_check')], [0, []]);

// The photo was replaced or removed while its check ran: the database finds no row and asks for nothing.
for (const recorded of ['foto-unscharf', 'foto-lesbar']) {
  reset();
  answers.save_photo_check = false;
  assert.deepEqual((await checkPhoto(recorded)).body, { verdict: null }, recorded);
}
// Gone or closed while the provider counted its tokens, it goes there no second time, and nothing is charged.
for (const table of ['photo_case_files', 'automation_releases']) {
  reset();
  duringCount = () => {
    world.tables[table] = [];
  };
  assert.deepEqual((await checkPhoto('foto-lesbar')).body, { verdict: null }, table);
  assert.deepEqual([counts.length, requests.length, outcomes(), settled()], [1, 0, [], ['failed']], table);
}

// A result that could not be saved is no verdict. A call the ledger could not take keeps the run's hold.
reset();
failing = 'save_photo_check';
const unsaved = await checkPhoto('foto-unscharf');
assert.deepEqual([unsaved.status, unsaved.body], [503, { error: 'unavailable' }]);
for (const offline of [false, true]) {
  reset();
  failing = offline ? '' : 'record_ai_run_attempt';
  answers.offline = offline;
  assert.deepEqual((await checkPhoto('foto-lesbar')).body, { verdict: null });
  assert.deepEqual([requests.length, callsOf('settle_ai_run'), callsOf('save_photo_check')], [1, [], []]);
}
assert.ok(!JSON.stringify(logged).includes('Therma'), 'no log names what the photo shows');
