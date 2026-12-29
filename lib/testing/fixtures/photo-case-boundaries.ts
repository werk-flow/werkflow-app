// The real photo case actions and reader over the in-memory database: a field worker, an organization
// without the release and another organization's case are refused; the link and the code leave the server
// once and reach the database only as hashes. supabase/tests/photo_cases.sql proves the grants and the
// functions' own checks.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mock } from 'bun:test';
import {
  CALLER_ID,
  installActionWorld,
  ORGANIZATION_A,
  ORGANIZATION_B,
  signInAs,
} from './action-boundary-world';
import { companyProfileRow } from './company-profile-rows';
import { assertRefused } from './operations-boundary-refusals';
import { photoCaseProgressRow, photoCaseRow } from './photo-case-rows';

process.env.NEXT_PUBLIC_SITE_URL = 'https://app.example.test';
process.env.EMAIL_OTP_HASH_SECRET = 'fixture-secret';

const OWN_CASE = '12761000-0000-4000-8000-000000000001';
const FOREIGN_CASE = '12761000-0000-4000-8000-000000000009';
const SENT_AT = '2026-12-01T10:00:00.000Z';

const world = installActionWorld({
  automation_releases: [{ organization_id: ORGANIZATION_A }],
  company_document_profiles: [{ ...companyProfileRow(ORGANIZATION_A, '', ''), phone: ' ' }],
  organizations: [{ id: ORGANIZATION_A, name: 'Haustechnik Sonnenberg GmbH' }],
  photo_case_progress: [
    photoCaseRow(OWN_CASE, ORGANIZATION_A),
    photoCaseRow('12761000-0000-4000-8000-000000000002', ORGANIZATION_A),
    photoCaseRow('12761000-0000-4000-8000-000000000003', ORGANIZATION_A, { received_at: SENT_AT }),
    photoCaseRow(FOREIGN_CASE, ORGANIZATION_B),
  ].map((row) => photoCaseProgressRow(row)),
});
let limiterAllows: boolean | null = true;
world.rpc = ({ name, args }) => {
  if (name === 'consume_rate_limit')
    return limiterAllows === null
      ? { data: null, error: { code: '08006', message: 'connection failure' } }
      : { data: limiterAllows, error: null };
  if (args.p_organization_id !== ORGANIZATION_A || args.p_case_id === FOREIGN_CASE)
    return { data: null, error: { code: 'P0001', message: 'photo_case_not_found' } };
  return { data: null, error: null };
};

const revalidated: string[] = [];
const cache = { ...(await import('next/cache')) };
mock.module('next/cache', () => ({
  ...cache,
  revalidatePath: (path: string) => revalidated.push(path),
}));
const { createPhotoCase, deletePhotoCase, issuePhotoCaseLink, withdrawPhotoRequest } = await import(
  '@/lib/photo-cases/actions'
);
const { readPhotoCasePage } = await import('@/lib/photo-cases/list-page-server');

const newCase = {
  organizationId: ORGANIZATION_A,
  attemptKey: '12761000-0000-4000-8000-000000000101',
  customerName: ' Erika Beispiel ',
  customerPhone: '',
};
const own = { organizationId: ORGANIZATION_A, caseId: OWN_CASE };
const deletion = { ...own, withRequest: true, answers: 1 };
const ROUND = '12761000-0000-4000-8000-000000000201';
const withdrawal = { ...own, requestId: ROUND };
const request = { attemptKey: ROUND, wanted: ' Das <b>Typenschild</b> ', replaces: null };
const everyAction = (organizationId: string) =>
  [
    ['createPhotoCase', () => createPhotoCase({ ...newCase, organizationId })],
    ['issuePhotoCaseLink', () => issuePhotoCaseLink({ ...own, organizationId })],
    ['issuePhotoCaseLink with a request', () => issuePhotoCaseLink({ ...own, organizationId, request })],
    ['withdrawPhotoRequest', () => withdrawPhotoRequest({ ...withdrawal, organizationId })],
    ['deletePhotoCase', () => deletePhotoCase({ ...deletion, organizationId })],
  ] as const;
const storeCalls = () => world.rpcCalls.filter((call) => call.name !== 'consume_rate_limit');

// A field worker is refused before the database, in a released organization too.
signInAs(world, 'employee');
await assertRefused(world, everyAction(ORGANIZATION_A), { success: false, error: 'not_authorized' }, 'none');

// An organization without the release is refused for its own Admin.
signInAs(world, 'admin', ORGANIZATION_B);
await assertRefused(
  world,
  everyAction(ORGANIZATION_B),
  { success: false, error: 'automation_not_released' },
  'reads',
);

// A page rendered for another organization than the active one writes nothing.
signInAs(world, 'buero');
await assertRefused(
  world,
  everyAction(ORGANIZATION_B),
  { success: false, error: 'organization_changed' },
  'none',
);
await assertRefused(
  world,
  [
    ['a case without a name', () => createPhotoCase({ ...newCase, customerName: '  ' })],
    ['a malformed case id', () => deletePhotoCase({ ...deletion, caseId: 'K-1' })],
    ['a malformed case id', () => issuePhotoCaseLink({ ...own, caseId: 'K-1' })],
    ['a malformed case id', () => withdrawPhotoRequest({ ...withdrawal, caseId: 'K-1' })],
    ['a malformed request id', () => withdrawPhotoRequest({ ...withdrawal, requestId: 'N-1' })],
    [
      'a request without a text',
      () => issuePhotoCaseLink({ ...own, request: { ...request, wanted: '\u0000 ' } }),
    ],
    [
      'a request that is too long',
      () => issuePhotoCaseLink({ ...own, request: { ...request, wanted: 'x'.repeat(501) } }),
    ],
  ],
  { success: false, error: 'invalid_input' },
  'none',
);

// Another organization's case gets no link and is not deleted.
for (const answer of [
  await issuePhotoCaseLink({ ...own, caseId: FOREIGN_CASE }),
  await issuePhotoCaseLink({ ...own, caseId: FOREIGN_CASE, request }),
  await withdrawPhotoRequest({ ...withdrawal, caseId: FOREIGN_CASE }),
  await deletePhotoCase({ ...deletion, caseId: FOREIGN_CASE }),
])
  assert.deepEqual(answer, { success: false, error: 'photo_case_not_found' });

// The limit refuses before a link exists, also when it cannot decide.
for (const [allows, error] of [
  [false, 'too_many_attempts'],
  [null, 'link_failed'],
] as const) {
  limiterAllows = allows;
  world.rpcCalls.length = 0;
  assert.deepEqual(await createPhotoCase(newCase), { success: false, error });
  assert.deepEqual(storeCalls(), []);
}
limiterAllows = true;

// A failed read of the open request must leave no link behind for a retry to duplicate.
world.rpcCalls.length = 0;
world.failingTables.add('photo_case_progress');
assert.deepEqual(await issuePhotoCaseLink(own), { success: false, error: 'link_failed' });
assert.equal(storeCalls().length, 0, 'a failed progress read must stop before issuing the link');
world.failingTables.delete('photo_case_progress');

// Büro gets the link and the code once; the database gets its organization, its actor and hashes only.
for (const [name, call] of [
  ['create_photo_case', () => createPhotoCase(newCase)],
  ['issue_photo_case_link', () => issuePhotoCaseLink(own)],
  ['ask_photo_case_customer', () => issuePhotoCaseLink({ ...own, request })],
] as const) {
  world.rpcCalls.length = 0;
  const answer = await call();
  assert.ok(answer.success, name);
  const { url, message, address, code } = answer.link;
  const token = /^https:\/\/app\.example\.test\/fotos#([A-Za-z0-9]{43})$/.exec(url)?.[1];
  assert.ok(token, 'the link carries its token after the #, in letters and digits');
  assert.match(code, /^[ACDEFGHJKLMNPQRTUVWXY34679]{8}$/);
  assert.equal(address, 'app.example.test/fotos');
  // A business without a saved name or phone number still signs the message.
  assert.ok(message.includes(url) && message.endsWith('Haustechnik Sonnenberg GmbH'));

  const [stored, ...others] = storeCalls();
  assert.ok(stored && others.length === 0, 'one database call');
  assert.equal(stored.name, name);
  if (name === 'ask_photo_case_customer') {
    assert.deepEqual(
      [stored.args.p_case_id, stored.args.p_attempt_key, stored.args.p_wanted, stored.args.p_replaces],
      [OWN_CASE, ROUND, 'Das <b>Typenschild</b>', null],
    );
    assert.ok(
      message.includes('fehlt noch etwas') && !message.includes('Typenschild'),
      'the page alone says what',
    );
  }
  assert.deepEqual([stored.args.p_organization_id, stored.args.p_actor_id], [ORGANIZATION_A, CALLER_ID]);
  assert.equal(stored.args.p_link_hash, createHash('sha256').update(token).digest('hex'));
  assert.match(String(stored.args.p_code_hash), /^[0-9a-f]{64}$/);
  assert.notEqual(stored.args.p_code_hash, createHash('sha256').update(code).digest('hex'), 'a keyed hash');
  const sent = JSON.stringify(world.rpcCalls);
  assert.ok(
    !sent.includes(token) && !sent.includes(code),
    'the database never receives the link or the code',
  );
}
// A further link for an open request says that something is missing, too.
const [ownProgress] = world.tables.photo_case_progress ?? [];
assert.ok(ownProgress);
ownProgress.open_round_id = ROUND;
const reminder = await issuePhotoCaseLink(own);
assert.ok(reminder.success && reminder.link.message.includes('fehlt noch etwas'));
ownProgress.open_round_id = null;

// A request is taken back by its id, inside the caller's own organization and case.
world.rpcCalls.length = 0;
assert.deepEqual(await withdrawPhotoRequest(withdrawal), { success: true });
assert.deepEqual(storeCalls(), [
  {
    name: 'withdraw_photo_case_round',
    args: {
      p_actor_id: CALLER_ID,
      p_organization_id: ORGANIZATION_A,
      p_case_id: OWN_CASE,
      p_round_id: ROUND,
    },
  },
]);

// The database learns whether the page showed the case as sent and with how many answers, and its refusal reaches the
// office.
for (const [withRequest, answers] of [
  [true, 2],
  [false, 0],
] as const) {
  world.rpcCalls.length = 0;
  assert.deepEqual(await deletePhotoCase({ ...own, withRequest, answers }), { success: true });
  assert.deepEqual(storeCalls(), [
    {
      name: 'delete_photo_case',
      args: {
        p_actor_id: CALLER_ID,
        p_organization_id: ORGANIZATION_A,
        p_case_id: OWN_CASE,
        p_with_request: withRequest,
        p_answers: answers,
      },
    },
  ]);
}
const accepts = world.rpc;
for (const error of ['photo_case_has_request', 'photo_case_has_work', 'photo_case_in_use']) {
  world.rpc = () => ({ data: null, error: { code: 'P0001', message: error } });
  assert.deepEqual(await deletePhotoCase(deletion), { success: false, error });
}
for (const error of ['photo_case_not_open', 'photo_case_changed', 'photo_case_received']) {
  world.rpc = ({ name }) =>
    name === 'consume_rate_limit'
      ? { data: true, error: null }
      : { data: null, error: { code: 'P0001', message: error } };
  revalidated.length = 0;
  assert.deepEqual(await issuePhotoCaseLink({ ...own, request }), { success: false, error });
  // The dialog stays open and holds the live refresh, so the refusal itself brings what changed.
  assert.deepEqual(revalidated, ['/automationen'], error);
  assert.deepEqual(await withdrawPhotoRequest(withdrawal), { success: false, error });
}
world.rpc = accepts;

// The reader counts and lists the organization's own cases.
const page = await readPhotoCasePage(ORGANIZATION_A, { stage: 'gesendet', page: 1 });
assert.deepEqual(page.counts, { gesendet: 2, geoeffnet: 0, fotos: 0, geprueft: 0, bereit: 1 });
assert.deepEqual(
  page.entries.map((entry) => [entry.id, entry.awaitsCustomer, entry.reminderDue]),
  [
    [OWN_CASE, true, true],
    ['12761000-0000-4000-8000-000000000002', true, true],
  ],
);
world.failingTables.add('photo_case_progress');
await assert.rejects(readPhotoCasePage(ORGANIZATION_A, { stage: 'gesendet', page: 1 }));
