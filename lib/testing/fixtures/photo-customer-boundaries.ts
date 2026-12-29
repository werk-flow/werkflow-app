// The real route handlers behind a photo link over the in-memory database, called without a session: every
// token that opens nothing gets one answer, a limiter that cannot decide refuses, and the database receives the
// organization of nobody and hashes only. supabase/tests/photo_cases.sql proves what the functions do,
// photo-upload-boundaries.ts what happens to a photo's bytes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { z } from '@/lib/zod';
import { installActionWorld, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { companyProfileRow } from './company-profile-rows';
import { installInMemoryBucket } from './in-memory-bucket';

process.env.EMAIL_OTP_HASH_SECRET = 'fixture-secret';
console.error = () => {};

const TOKENS = {
  valid: 'v'.repeat(43),
  expired: 'e'.repeat(43),
  ended: 'r'.repeat(43),
  sent: 's'.repeat(43),
  asked: 'a'.repeat(43),
  answered: 'b'.repeat(43),
  withdrawn: 'w'.repeat(43),
  closing: 'c'.repeat(43),
};
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const ATTEMPT = '12771000-0000-4000-8000-000000000001';
const ENTRY = {
  topic: 'heizung',
  answers: { betroffen: 'beides', erfunden: 'x' },
  text: ' Es bleibt kalt. ',
  street: 'Musterweg 5',
  postalCode: '12345',
  city: 'Musterstadt',
  phone: '',
};

const CASE = '12771000-0000-4000-8000-0000000000c1';
const PHOTO = { id: '12771000-0000-4000-8000-000000000011', topic: 'heizung', slot: 'typenschild' };
const STORED_PHOTO = { ...PHOTO, id: '12771000-0000-4000-8000-000000000012' };
/** What the office asked for after the first sending, in a case of its own. */
const FURTHER_CASE = '12771000-0000-4000-8000-0000000000c2';
const ROUND = '12771000-0000-4000-8000-0000000000d1';
const FURTHER_PHOTO = { id: '12771000-0000-4000-8000-000000000013', topic: 'nachgereicht', slot: 'eins' };
const FURTHER_STATES = ['asked', 'answered', 'withdrawn'];

installInMemoryBucket();
const world = installActionWorld({
  company_document_profiles: [
    {
      ...companyProfileRow(ORGANIZATION_A, 'Haustechnik Sonnenberg GmbH', 'Geheimweg 1'),
      phone: '0221 5550100',
    },
  ],
  // Organization B has no release: it never had one, or it ended.
  automation_releases: [{ organization_id: ORGANIZATION_A }],
  photo_case_files: [
    { ...STORED_PHOTO, organization_id: ORGANIZATION_A, case_id: CASE, title: 'Typenschild' },
    // A separate read outside the opening lock would see a different upload for the same slot.
    { ...PHOTO, id: ROUND, organization_id: ORGANIZATION_A, case_id: FURTHER_CASE, document_id: ROUND },
    { ...FURTHER_PHOTO, id: ATTEMPT, organization_id: ORGANIZATION_A, case_id: FURTHER_CASE },
    // Another case of the same organization, and the same case id under another organization.
    { ...PHOTO, organization_id: ORGANIZATION_A, case_id: ATTEMPT, title: 'Typenschild' },
    { ...PHOTO, id: CASE, organization_id: ORGANIZATION_B, case_id: CASE, title: 'Typenschild' },
  ].map((photo) => ({ document_id: null, ...photo })),
  photo_case_tokens: Object.entries(TOKENS).map(([state, token]) => ({
    token_hash: hash(token),
    organization_id: state === 'ended' ? ORGANIZATION_B : ORGANIZATION_A,
    case_id: FURTHER_STATES.includes(state) ? FURTHER_CASE : CASE,
    round_id: FURTHER_STATES.includes(state) ? ROUND : null,
    expires_at: state === 'expired' ? '2020-01-01T00:00:00.000Z' : '2999-01-01T00:00:00.000Z',
  })),
});
signInAs(world, null);

const limits = { refused: '', unavailable: false };
/** The hash of the one code the office read out, once the first redemption named it. */
let usedCode: { code: unknown; link: unknown } | null = null;
const invalid = { data: null, error: { code: 'P0001', message: 'photo_link_invalid' } };
world.rpc = ({ name, args }) => {
  if (name === 'consume_rate_limit') {
    if (limits.unavailable) return { data: null, error: { code: '08006', message: 'connection failure' } };
    return { data: args.p_action !== limits.refused, error: null };
  }
  if (name === 'redeem_photo_case_code') {
    usedCode ??= { code: args.p_code_hash, link: args.p_link_hash };
    return usedCode.code === args.p_code_hash && usedCode.link === args.p_link_hash
      ? { data: null, error: null }
      : invalid;
  }
  const state = LINKS.get(args.p_link_hash);
  if (!state) return invalid;
  if (name === 'open_photo_case_round')
    return {
      data: [
        {
          state,
          round_id: ROUND,
          wanted: state === 'asked' ? 'Ein <b>Foto</b>' : null,
          photos: state === 'asked' ? [FURTHER_PHOTO] : [],
        },
      ],
      error: null,
    };
  if (name === 'reserve_photo_case_file' && state === 'ready')
    return { data: args.p_file_id === STORED_PHOTO.id, error: null };
  return state === 'withdrawn'
    ? { data: null, error: { code: 'P0001', message: 'photo_case_withdrawn' } }
    : { data: state === 'received', error: null };
};
/** What the database says each link stands for. */
const LINKS = new Map<unknown, string>([
  [hash(TOKENS.valid), 'ready'],
  [hash(TOKENS.sent), 'received'],
  [hash(TOKENS.asked), 'asked'],
  [hash(TOKENS.answered), 'received'],
  [hash(TOKENS.withdrawn), 'withdrawn'],
]);

const handlers = {
  oeffnen: (await import('@/app/api/fotos/oeffnen/route')).POST,
  code: (await import('@/app/api/fotos/code/route')).POST,
  senden: (await import('@/app/api/fotos/senden/route')).POST,
  'foto-ticket': (await import('@/app/api/fotos/foto-ticket/route')).POST,
  'foto-fertig': (await import('@/app/api/fotos/foto-fertig/route')).POST,
  'foto-entfernen': (await import('@/app/api/fotos/foto-entfernen/route')).POST,
  'foto-pruefen': (await import('@/app/api/fotos/foto-pruefen/route')).POST,
};
type Step = keyof typeof handlers;

async function call(step: Step, body: unknown, headers: Record<string, string> = {}) {
  world.rpcCalls.length = 0;
  const response = await handlers[step](
    new Request(`https://app.example.test/api/fotos/${step}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Sec-Fetch-Site': 'same-origin',
        'x-forwarded-for': '203.0.113.7',
        ...headers,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
  assert.equal(response.headers.get('set-cookie'), null, `${step} sets no cookie`);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const answer: unknown = await response.json();
  return { status: response.status, body: answer };
}
const storeCalls = () => world.rpcCalls.filter(({ name }) => name !== 'consume_rate_limit');
const BODIES = {
  oeffnen: { token: TOKENS.valid },
  code: { code: 'ACDE-FGHJ', attemptKey: ATTEMPT },
  senden: { token: TOKENS.valid, ...ENTRY },
  'foto-ticket': { token: TOKENS.valid, id: PHOTO.id, sizeBytes: 1000 },
  'foto-fertig': { token: TOKENS.valid, ...PHOTO },
  'foto-entfernen': { token: TOKENS.valid, id: PHOTO.id },
  'foto-pruefen': { token: TOKENS.valid, id: STORED_PHOTO.id },
} as const;
const LINK_STEPS = [
  'oeffnen',
  'senden',
  'foto-ticket',
  'foto-fertig',
  'foto-entfernen',
  'foto-pruefen',
] as const;
const STEPS = ['code', ...LINK_STEPS] as const;
const withToken = (step: (typeof LINK_STEPS)[number], token: string) =>
  call(step, { ...BODIES[step], token });

// One answer for every token that opens nothing: nobody learns which links exist or existed.
const REFUSED = { status: 404, body: { error: 'photo_link_invalid' } };
// Such a token gets it also while the organization is at its limit, and uses nothing of that limit up.
for (const refused of ['', 'photo_page_per_organization'])
  for (const step of LINK_STEPS)
    for (const [label, token] of [
      ['invented', 'x'.repeat(43)],
      ['cut short', TOKENS.valid.slice(1)],
      ['empty', ''],
      ['far too long', 'v'.repeat(500)],
      ['expired', TOKENS.expired],
      ['of an organization without the release', TOKENS.ended],
      ['a stored hash instead of its token', hash(TOKENS.valid)],
    ] as const) {
      limits.refused = refused;
      assert.deepEqual(await withToken(step, token), REFUSED, `${step}: ${label}`);
      assert.ok(
        !world.rpcCalls.some(({ args }) => args.p_action === 'photo_page_per_organization'),
        `${step}: ${label} counts for no organization`,
      );
    }
limits.refused = '';
// The database decides again under its lock: a link that closed since the read is refused alike.
for (const step of ['oeffnen', 'senden', 'foto-ticket', 'foto-entfernen', 'foto-pruefen'] as const)
  assert.deepEqual(await withToken(step, TOKENS.closing), REFUSED, `${step}: closed in between`);

// Refused before the database: a page of another origin, a form, and a body that is no entry.
for (const step of STEPS) {
  for (const headers of [
    { 'Sec-Fetch-Site': 'cross-site' },
    { Origin: 'https://example.test' },
    { 'Content-Type': 'text/plain' },
  ]) {
    assert.deepEqual(await call(step, BODIES[step], headers), {
      status: 403,
      body: { error: 'forbidden_origin' },
    });
    assert.deepEqual(world.rpcCalls, [], 'a foreign page uses up no limit');
  }
  for (const body of ['no json', {}, 'x'.repeat(40_000)]) {
    assert.deepEqual(await call(step, body), { status: 400, body: { error: 'invalid_input' } });
    assert.deepEqual(storeCalls(), []);
  }
}
for (const change of [{ topic: 'gas' }, { text: 'x'.repeat(2001) }, { answers: 'keine' }])
  assert.equal((await call('senden', { ...BODIES.senden, ...change })).status, 400);
for (const change of [{ id: '../fremd' }, { topic: 'gas' }, { slot: 'raum' }])
  assert.equal((await call('foto-fertig', { ...BODIES['foto-fertig'], ...change })).status, 400);

// Each limit names itself, and none that cannot decide lets a call through.
for (const [step, action, error] of [
  ['code', 'photo_code_per_ip', 'too_many_from_address'],
  ...LINK_STEPS.flatMap((step) => [
    [step, 'photo_page_per_ip', 'too_many_from_address'] as const,
    [step, 'photo_page_per_link', 'too_many_for_link'] as const,
    [step, 'photo_page_per_organization', 'too_many_for_business'] as const,
  ]),
  ['foto-ticket', 'photo_upload_per_link', 'too_many_photos_for_link'],
  ['foto-ticket', 'photo_upload_per_case', 'too_many_photos_for_case'],
  ['foto-ticket', 'photo_upload_per_organization', 'too_many_photos_for_business'],
] as const) {
  limits.refused = action;
  assert.deepEqual(await call(step, BODIES[step]), { status: 429, body: { error } }, `${step}: ${action}`);
  assert.deepEqual(storeCalls(), []);
}
// The last upload succeeded but its answer was lost. Only a new photo needs another upload allowance.
const recovery = { ...BODIES['foto-ticket'], id: STORED_PHOTO.id };
limits.refused = 'photo_upload_per_link';
assert.deepEqual(await call('foto-ticket', recovery), { status: 200, body: { uploadUrl: null } });
assert.deepEqual(world.rpcCalls.map(({ args }) => args.p_action).filter(Boolean), [
  'photo_page_per_ip',
  'photo_page_per_link',
  'photo_page_per_organization',
]);
assert.deepEqual(await call('foto-ticket', BODIES['foto-ticket']), {
  status: 429,
  body: { error: 'too_many_photos_for_link' },
});
assert.deepEqual(await call('foto-ticket', { ...recovery, token: TOKENS.closing }), REFUSED);
limits.refused = '';
world.failingTables.add('photo_case_files');
assert.deepEqual(await call('foto-ticket', recovery), { status: 503, body: { error: 'unavailable' } });
assert.deepEqual(storeCalls(), []);
world.failingTables.delete('photo_case_files');
limits.unavailable = true;
for (const step of STEPS) {
  assert.deepEqual(await call(step, BODIES[step]), { status: 503, body: { error: 'unavailable' } });
  assert.deepEqual(storeCalls(), []);
}
limits.unavailable = false;

// A valid link shows the business's name, address and phone number and nothing else of either side.
const business = {
  name: 'Haustechnik Sonnenberg GmbH',
  address: ['Sonnenweg 1', '01234 Sonnenstadt'],
  phone: '0221 5550100',
};
assert.deepEqual(await withToken('oeffnen', TOKENS.valid), {
  status: 200,
  // Of its photos, the page gets what it asked for, never a picture or a path, and none of another case.
  body: { state: 'ready', business, photos: [STORED_PHOTO] },
});
assert.deepEqual(storeCalls(), [{ name: 'open_photo_case', args: { p_link_hash: hash(TOKENS.valid) } }]);
assert.deepEqual(await withToken('oeffnen', TOKENS.sent), {
  status: 200,
  body: { state: 'received', business },
});

// A link for something further shows that request and what waits for it: of the first round not even that there were
// photos. Once it is answered or taken back it shows no text either.
assert.deepEqual(await withToken('oeffnen', TOKENS.asked), {
  status: 200,
  body: {
    state: 'asked',
    business,
    photos: [FURTHER_PHOTO],
    request: { id: ROUND, text: 'Ein <b>Foto</b>' },
  },
});
assert.deepEqual(storeCalls(), [
  {
    name: 'open_photo_case_round',
    args: { p_organization_id: ORGANIZATION_A, p_link_hash: hash(TOKENS.asked) },
  },
]);
for (const [token, state] of [
  [TOKENS.answered, 'received'],
  [TOKENS.withdrawn, 'withdrawn'],
] as const)
  assert.deepEqual(await withToken('oeffnen', token), { status: 200, body: { state, business } });

// The office takes the request back while the page opens, and the next one already has a photo: the page names nothing of it.
const answersOf = world.rpc;
const files = world.tables.photo_case_files ?? [];
const NEXT_PHOTO = '12771000-0000-4000-8000-000000000014';
world.rpc = (call) => {
  const answer = answersOf(call);
  if (call.name === 'open_photo_case_round')
    files.push({
      ...FURTHER_PHOTO,
      id: NEXT_PHOTO,
      organization_id: ORGANIZATION_A,
      case_id: FURTHER_CASE,
      document_id: null,
    });
  return answer;
};
const openedMeanwhile = await withToken('oeffnen', TOKENS.asked);
assert.equal(openedMeanwhile.status, 200);
assert.ok(!JSON.stringify(openedMeanwhile.body).includes(NEXT_PHOTO), 'a photo of the next request is named');
world.rpc = answersOf;
files.splice(
  files.findIndex(({ id }) => id === NEXT_PHOTO),
  1,
);

// Its answer reaches the function of the further sending under the link's own organization; a text of blanks is none.
const ANSWER = { requestId: ROUND, text: ' Unten <i>links</i>. ', photoIds: [FURTHER_PHOTO.id] };
const furtherCall = (answer: object) => call('senden', { token: TOKENS.asked, ...ANSWER, ...answer });
for (const [text, stored] of [
  [ANSWER.text, 'Unten <i>links</i>.'],
  [' \n ', null],
] as const) {
  assert.deepEqual(await furtherCall({ text }), { status: 200, body: { repeated: false } });
  assert.deepEqual(storeCalls(), [
    {
      name: 'send_photo_case_round',
      args: {
        p_organization_id: ORGANIZATION_A,
        p_link_hash: hash(TOKENS.asked),
        p_round_id: ROUND,
        p_answer: stored,
        p_photo_ids: [FURTHER_PHOTO.id],
      },
    },
  ]);
}
assert.deepEqual(await call('senden', { token: TOKENS.withdrawn, ...ANSWER }), {
  status: 409,
  body: { error: 'photo_case_withdrawn' },
});
// No link does the other round's work, and no answer is larger than its page allows.
const REFUSED_INPUT = { status: 400, body: { error: 'invalid_input' } };
for (const refused of [
  () => call('senden', { token: TOKENS.valid, ...ANSWER }),
  () => withToken('senden', TOKENS.asked),
  () => call('foto-fertig', { token: TOKENS.valid, ...FURTHER_PHOTO }),
  () => withToken('foto-fertig', TOKENS.asked),
  () => furtherCall({ text: 'x'.repeat(2001) }),
  () => furtherCall({ photoIds: Array.from({ length: 6 }, () => FURTHER_PHOTO.id) }),
  () => furtherCall({ requestId: 'N-1' }),
]) {
  assert.deepEqual(await refused(), REFUSED_INPUT);
  assert.deepEqual(storeCalls(), []);
}

// The entry reaches the database as the office reads it; a repeat of a sent case says that nothing was changed.
for (const [token, repeated] of [
  [TOKENS.sent, true],
  [TOKENS.valid, false],
] as const)
  assert.deepEqual(await withToken('senden', token), { status: 200, body: { repeated } });
await withToken('senden', TOKENS.valid);
assert.deepEqual(storeCalls(), [
  {
    name: 'send_photo_case',
    args: {
      p_link_hash: hash(TOKENS.valid),
      p_topic: 'heizung',
      p_answers: { betroffen: 'beides' },
      p_summary: 'Heizung: Es bleibt kalt.',
      p_details: 'Es bleibt kalt.\n\nWas geht nicht? Beides',
      p_phone: null,
      p_address: 'Musterweg 5, 12345 Musterstadt',
    },
  },
]);
assert.ok(!JSON.stringify(world.rpcCalls).includes(TOKENS.valid), 'the database never receives the link');

// A code yields one link per attempt: a repeat names the same one, another attempt finds the code used.
const first = await call('code', BODIES.code);
assert.equal(first.status, 200);
const { token: yielded } = z.object({ token: z.string().regex(/^[A-Za-z0-9]{43}$/) }).parse(first.body);
assert.equal(storeCalls()[0]?.args.p_link_hash, hash(yielded));
const sent = JSON.stringify(world.rpcCalls);
assert.ok(!sent.includes('ACDE') && !sent.includes(yielded), 'the database receives hashes only');
assert.deepEqual(await call('code', { ...BODIES.code, code: ' acdefghj ' }), first, 'however it was typed');
const otherAttempt = { ...BODIES.code, attemptKey: ATTEMPT.replace(/1$/, '2') };
assert.deepEqual(await call('code', otherAttempt), REFUSED);
assert.deepEqual(await call('code', { ...BODIES.code, code: 'ACDEFGHK' }), REFUSED);

// A failure of the database is no refusal, and its text stays on the server.
world.failingTables.add('photo_case_tokens');
for (const step of LINK_STEPS)
  assert.deepEqual(await withToken(step, TOKENS.valid), { status: 503, body: { error: 'unavailable' } });
