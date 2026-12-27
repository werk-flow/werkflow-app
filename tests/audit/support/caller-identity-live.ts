import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createInterface } from 'node:readline';
import { mock } from 'bun:test';
import { createClient, isAuthSessionMissingError } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';
import { z } from 'zod';

// Drives the real identity code (lib/data/cached.ts, lib/org/action-context.ts)
// against the running local stack with real sessions of made-up people.
// tests/audit/security/caller-identity.spec.ts creates the people, passes them
// as one line on standard input and checks the exit code. Only the framework's cookies are
// replaced, and single requests are changed on purpose.

// The spec holds standard input open. It closes when the spec's process is gone,
// and this one ends with it: Bun would keep a core busy on an await that never settles.
const input = createInterface({ input: process.stdin });
const people = new Promise<string>((settle) => input.once('line', settle));
input.once('close', () => process.exit(1));

const personSchema = z.object({
  id: z.string(),
  email: z.string(),
  session: z.looseObject({
    access_token: z.string(),
    refresh_token: z.string(),
    expires_at: z.number(),
    expires_in: z.number(),
  }),
});
const { url, secretKey, organizationId, foreignOrganizationId, admin, employee, foreigner, refused } = z
  .object({
    url: z.url(),
    secretKey: z.string(),
    organizationId: z.string(),
    foreignOrganizationId: z.string(),
    /** Admin of `organizationId`. */
    admin: personSchema,
    /** Employee of `organizationId` only. */
    employee: personSchema,
    /** Admin of `foreignOrganizationId` only. */
    foreigner: personSchema,
    /** People Supabase Auth refuses, by reason. */
    refused: z.object({
      signedOut: personSchema,
      banned: personSchema,
      deleted: personSchema,
      expired: personSchema,
      forged: personSchema,
    }),
  })
  .parse(JSON.parse(await people));
type Person = z.infer<typeof personSchema>;

const OWN_MEMBERSHIPS = '/rest/v1/rpc/get_caller_memberships';
const MEMBERSHIPS = '/rest/v1/organization_members';
const AUTH_USER = '/auth/v1/user';

const cookieJars = new AsyncLocalStorage<Map<string, string>>();
mock.module('server-only', () => ({}));
mock.module('next/headers', () => ({
  cookies: async () => {
    const jar = cookieJars.getStore() ?? new Map<string, string>();
    return {
      get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      set: ({ name, value }: { name: string; value: string }) => jar.set(name, value),
    };
  },
}));

let requested: string[] = [];
/** Answers one path instead of the stack, or changes how it is asked. */
type Change = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
const changes = new Map<string, Change>();
const realFetch = globalThis.fetch;
globalThis.fetch = Object.assign(
  (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input.toString());
    requested.push(pathname);
    return (changes.get(pathname) ?? realFetch)(input, init);
  },
  { preconnect: realFetch.preconnect },
);
const connectionLost: Change = () => Promise.reject(new TypeError('fetch failed'));
const serverError: Change = async () =>
  Response.json({ code: '42703', message: 'column gone' }, { status: 500 });
/** The person's true answer with changed rows. */
const withRows =
  (change: (row: Record<string, unknown>) => unknown[]): Change =>
  async (input, init) => {
    const answer = z
      .object({ user_id: z.string(), memberships: z.array(z.looseObject({})) })
      .parse(await (await realFetch(input, init)).json());
    return Response.json({ ...answer, memberships: answer.memberships.flatMap(change) });
  };
const malformed = [
  withRows(() => [{}]),
  withRows((row) => [{ ...row, organizations: null }]),
  withRows((row) => [{ ...row, role: 'admin' }, row]),
];
/** The question reaches the database with another person's token. */
const askedAs =
  (person: Person): Change =>
  (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set('authorization', `Bearer ${person.session.access_token}`);
    return realFetch(input, { ...init, headers });
  };

const logged: string[] = [];
console.error = (...parts: unknown[]) =>
  void logged.push(parts.map((part) => JSON.stringify(part)).join(' '));

const { getAuthenticatedUser, getCachedMemberships, getUserWithMemberships } = await import(
  '@/lib/data/cached'
);
const { resolveActionContextFor } = await import('@/lib/org/action-context');
const { resolvePageMembership } = await import('@/lib/org/page-context');
const { resolveFieldSyncContext } = await import('@/lib/field-sync/caller');
const { withReadRequest } = await import('@/lib/data/read-request-cache');
const { AuthUnavailableError } = await import('@/lib/auth/identity-errors');

const storageKey = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
function cookiesOf(person: Person): Map<string, string> {
  return new Map([
    [storageKey, `base64-${Buffer.from(JSON.stringify(person.session)).toString('base64url')}`],
  ]);
}
const as = <Result>(person: Person, act: () => Promise<Result>): Promise<Result> =>
  cookieJars.run(cookiesOf(person), act);

/** Runs `act` with these changed requests; returns what it answered, requested and logged. */
async function observe<Result>(act: () => Promise<Result>, changed: Record<string, Change> = {}) {
  requested = [];
  logged.length = 0;
  for (const [path, change] of Object.entries(changed)) changes.set(path, change);
  try {
    const answer = await act();
    return { answer, requested: requested.toSorted(), logged: logged.join('\n') };
  } finally {
    changes.clear();
  }
}
const member =
  (person: Person, organization = organizationId) =>
  () =>
    as(person, () => resolveActionContextFor(organization));
/** What a page asks for: the identity, then the memberships. */
const page = (person: Person) => () =>
  as(person, () =>
    withReadRequest(new Request('http://localhost/'), async () => {
      const caller = await getUserWithMemberships();
      return caller && (await getCachedMemberships(caller.user.id)).map(({ orgId }) => orgId);
    }),
  );
const employeeContext = {
  success: true,
  context: { userId: employee.id, orgId: organizationId, role: 'employee', isManagerOrAbove: false },
};
const BESIDE = [AUTH_USER, OWN_MEMBERSHIPS];

// 1. An action and a page ask who the caller is and where they are a member at the same time.
const accepted = await observe(member(employee));
assert.deepEqual(accepted, { answer: employeeContext, requested: BESIDE, logged: '' });
assert.deepEqual(await observe(page(employee)), { answer: [organizationId], requested: BESIDE, logged: '' });
let asked = 0;
let sideBySide = true;
const answered: Change = async (input, init) => {
  asked += 1;
  const response = await realFetch(input, init);
  sideBySide &&= asked === 2;
  return response;
};
await observe(member(employee), { [AUTH_USER]: answered, [OWN_MEMBERSHIPS]: answered });
assert.ok(sideBySide, 'both questions are on their way before either is answered');
// A page that asks before its layout does, and a field sync request with the session cookie.
const rendered = await observe(() => as(employee, resolvePageMembership));
assert.equal(rendered.answer.membership?.orgId, organizationId);
assert.deepEqual(rendered.requested, BESIDE, 'a page');
const syncRequest = new Request('http://localhost/', { headers: { 'content-type': 'application/json' } });
const synced = await observe(() => as(employee, () => resolveFieldSyncContext(syncRequest)));
assert.deepEqual(synced, { answer: employeeContext, requested: BESIDE, logged: '' }, 'field sync');
const alone = await observe(() => as(employee, async () => (await getAuthenticatedUser())?.id));
assert.deepEqual(alone, { answer: employee.id, requested: [AUTH_USER], logged: '' }, 'identity alone');

const mixed = await observe(() =>
  as(employee, () =>
    withReadRequest(new Request('http://localhost/'), () =>
      Promise.all([getAuthenticatedUser(), getUserWithMemberships(), getAuthenticatedUser()]),
    ),
  ),
);
assert.deepEqual(
  mixed.requested.filter((path) => path === AUTH_USER),
  [AUTH_USER],
  'one check per request',
);

// 2. Supabase Auth alone decides. The database still answers a signed-out session's living token.
const signedOutAnswer = await realFetch(`${url}${OWN_MEMBERSHIPS}`, {
  method: 'POST',
  headers: { apikey: secretKey, authorization: `Bearer ${refused.signedOut.session.access_token}` },
});
assert.equal(
  z.object({ user_id: z.string() }).parse(await signedOutAnswer.json()).user_id,
  refused.signedOut.id,
);
for (const [reason, person] of Object.entries(refused)) {
  const action = await observe(member(person));
  assert.deepEqual(action.answer, { success: false, error: 'not_authenticated' }, `${reason}: an action`);
  assert.equal(action.logged, '', `${reason}: a refusal is no failure`);
  assert.equal((await observe(page(person))).answer, null, `${reason}: a page`);
}
const cookies = cookiesOf(refused.signedOut);
await cookieJars.run(cookies, getUserWithMemberships);
assert.equal(cookies.get(storageKey), '', 'a signed-out session leaves the cookies');
// auth-js also reports this session in the background, where nobody can catch it.
process.on('unhandledRejection', (reason) => assert.ok(isAuthSessionMissingError(reason), String(reason)));
const lapsed = cookiesOf({ ...employee, session: { ...employee.session, refresh_token: '', expires_at: 1 } });
const unrefreshable = await observe(() => cookieJars.run(lapsed, getUserWithMemberships));
assert.deepEqual(
  unrefreshable,
  { answer: null, requested: [], logged: '' },
  'an expired session that has no refresh token',
);
assert.equal(lapsed.get(storageKey), '', 'and it leaves the cookies');
const visitor = await observe(() => cookieJars.run(new Map(), getUserWithMemberships));
assert.deepEqual(visitor, { answer: null, requested: [], logged: '' }, 'no session, no request');

// 3. Auth cannot answer while the memberships arrive: a failure, never access and never signed out.
for (const failure of [connectionLost, serverError]) {
  for (const ask of [member(employee), page(employee), member(refused.signedOut)]) {
    await assert.rejects(observe<unknown>(ask, { [AUTH_USER]: failure }), AuthUnavailableError);
  }
}

// 4. The memberships fail or belong to somebody else: they are dropped, and the read after the check answers.
for (const change of [connectionLost, serverError, ...malformed, askedAs(foreigner)]) {
  for (const fallback of [
    await observe(member(employee), { [OWN_MEMBERSHIPS]: change }),
    await observe(page(employee), { [OWN_MEMBERSHIPS]: change }),
  ]) {
    assert.deepEqual(fallback.answer, Array.isArray(fallback.answer) ? [organizationId] : employeeContext);
    assert.deepEqual(fallback.requested, [AUTH_USER, MEMBERSHIPS, OWN_MEMBERSHIPS]);
    assert.ok(fallback.logged.includes('Caller memberships dropped'), fallback.logged);
    for (const secret of [employee.id, foreigner.id, employee.email, organizationId, 'eyJ', 'column gone']) {
      assert.ok(!fallback.logged.includes(secret), 'the log line carries only a classification');
    }
  }
}

// 5. A foreign organization is refused, in both directions.
for (const ask of [member(employee, foreignOrganizationId), member(foreigner)]) {
  assert.deepEqual((await observe(ask)).answer, { success: false, error: 'not_a_member' });
}

// 6. Callers at the same time each get their own identity and organization.
const crowd = await Promise.all(
  Array.from({ length: 20 }, async (_, index) => {
    const [person, organization] =
      index % 2 === 0 ? [employee, organizationId] : [foreigner, foreignOrganizationId];
    const [context, organizations] = await Promise.all([member(person, organization)(), page(person)()]);
    return { person, organization, context, organizations };
  }),
);
for (const { person, organization, context, organizations } of crowd) {
  assert.equal(context.success && context.context.userId, person.id);
  assert.deepEqual(organizations, [organization]);
}

// 7. An expired access token is refreshed once, for both questions.
const expired = { ...employee, session: { ...employee.session, expires_at: 1 } };
const refreshed = await observe(member(expired));
assert.deepEqual(refreshed.answer, employeeContext);
assert.deepEqual(refreshed.requested, ['/auth/v1/token', ...BESIDE]);

// 8. Suspension and removal count from the next request on.
const database = createClient<Database>(url, secretKey, { auth: { persistSession: false } });
const { data: record } = await database
  .from('employee_records')
  .select('id')
  .eq('organization_id', organizationId)
  .eq('user_id', employee.id)
  .single()
  .throwOnError();
const signedInAt = new Date((employee.session.expires_at - employee.session.expires_in) * 1000).toISOString();
const access = async (kind: 'suspend_now' | 'activate_now', version: number): Promise<void> => {
  await database
    .rpc('set_personnel_access_transition', {
      p_actor_id: admin.id,
      p_organization_id: organizationId,
      p_employee_record_id: record.id,
      p_expected_version: version,
      p_transition_kind: kind,
      p_effective_at: signedInAt,
      p_reason: 'Zugang geändert',
      p_operation_id: crypto.randomUUID(),
      p_request_hash: 'c'.repeat(64),
    })
    .throwOnError();
};
const membership = async () => {
  const { answer, requested: paths } = await observe(member(employee));
  assert.deepEqual(paths, BESIDE, 'the answer came with the check');
  return answer.success ? 'member' : answer.error;
};
await access('suspend_now', 0);
assert.equal(await membership(), 'not_a_member', 'a suspended person has no organization');
await access('activate_now', 1);
assert.equal(await membership(), 'member');
await database
  .from('organization_members')
  .delete()
  .eq('organization_id', organizationId)
  .eq('user_id', employee.id)
  .throwOnError();
assert.equal(await membership(), 'not_a_member', 'a removed membership is gone at once');

// 9. Without a chosen organization the first membership counts, and it is the same one after a failed read.
await database
  .from('organization_members')
  .insert({
    organization_id: organizationId,
    user_id: foreigner.id,
    role: 'employee',
    joined_at: '2020-01-01T00:00:00Z',
  })
  .throwOnError();
for (const changed of [{}, { [OWN_MEMBERSHIPS]: serverError }]) {
  const { answer } = await observe(page(foreigner), changed);
  assert.deepEqual(answer, [organizationId, foreignOrganizationId], 'the oldest membership comes first');
}

process.exit(0);
