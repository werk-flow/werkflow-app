import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mock } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';
import { z } from 'zod';

// Drives the real identity code (lib/data/cached.ts, lib/org/action-context.ts)
// against the running local stack with real sessions of made-up people.
// tests/audit/security/caller-identity.spec.ts creates the people, passes them
// on standard input and checks the exit code. Only the framework's cookies are
// replaced, and single requests fail on purpose.

const personSchema = z.object({
  id: z.string(),
  email: z.string(),
  session: z.looseObject({ expires_at: z.number(), expires_in: z.number() }),
});
const { url, secretKey, organizationId, foreignOrganizationId, admin, employee, foreigner, signedOut } = z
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
    /** A person whose session was signed out while their token still lives. */
    signedOut: personSchema,
  })
  .parse(await Bun.stdin.json());
type Person = z.infer<typeof personSchema>;

const CONFIRM = '/rest/v1/rpc/confirm_caller';
const AUTH_USER = '/auth/v1/user';
const AUTH_VERSION = '/auth/v1/health';

const cookieJars = new AsyncLocalStorage<Map<string, string>>();
mock.module('server-only', () => ({}));
mock.module('next/headers', () => ({
  cookies: async () => {
    const jar = cookieJars.getStore() ?? new Map<string, string>();
    return {
      get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
      set: ({ name, value }: { name: string; value: string }) => jar.set(name, value),
    };
  },
}));

let requested: string[] = [];
let versionAnswer: Promise<Response> | null = null;
const failures = new Map<string, () => Response>();
const realFetch = globalThis.fetch;
globalThis.fetch = Object.assign(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input.toString());
    requested.push(pathname);
    const failure = failures.get(pathname);
    const answer = failure ? Promise.resolve().then(failure) : realFetch(input, init);
    if (pathname === AUTH_VERSION) versionAnswer = answer;
    return answer;
  },
  { preconnect: realFetch.preconnect },
);
const connectionLost = (): Response => {
  throw new TypeError('fetch failed');
};
const serverError = (): Response => Response.json({ code: '42703', message: 'column gone' }, { status: 500 });

const logged: string[] = [];
console.error = (...parts: unknown[]) =>
  void logged.push(parts.map((part) => JSON.stringify(part)).join(' '));

const { getAuthenticatedUser, getCachedMemberships } = await import('@/lib/data/cached');
const { resolveActionContextFor } = await import('@/lib/org/action-context');
const { withReadRequest } = await import('@/lib/data/read-request-cache');
const { AuthUnavailableError } = await import('@/lib/auth/identity-errors');

const storageKey = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
function as<Result>(person: Person, act: () => Promise<Result>): Promise<Result> {
  const cookie = `base64-${Buffer.from(JSON.stringify(person.session)).toString('base64url')}`;
  return cookieJars.run(new Map([[storageKey, cookie]]), act);
}

/** Runs `act` with these requests failing; returns what it answered, requested and logged. */
async function observe<Result>(act: () => Promise<Result>, failing: Record<string, () => Response> = {}) {
  requested = [];
  logged.length = 0;
  for (const [path, failure] of Object.entries(failing)) failures.set(path, failure);
  try {
    const answer = await act();
    return { answer, requested: [...requested], logged: [...logged] };
  } finally {
    failures.clear();
  }
}
const identity = (person: Person) => () => as(person, async () => (await getAuthenticatedUser())?.id ?? null);

// 1. Until the running Auth version is known, Auth decides. The version is read beside the request.
const first = await observe(identity(employee));
assert.equal(first.answer, employee.id);
assert.ok(
  first.requested.includes(AUTH_USER) && !first.requested.includes(CONFIRM),
  'an unknown version asks Auth',
);
assert.ok(versionAnswer, 'the first request started the version read');
await versionAnswer;
await new Promise((settle) => setTimeout(settle));
const second = await observe(identity(employee));
assert.ok(
  second.requested.includes(CONFIRM),
  'The running Auth version is not in COMPARED_AUTH_VERSIONS (lib/auth/caller-confirmation.ts)',
);

// 2. One request answers who is asking and where they are a member.
const confirmed = await observe(() => as(employee, () => resolveActionContextFor(organizationId)));
assert.deepEqual(confirmed.answer, {
  success: true,
  context: { userId: employee.id, orgId: organizationId, role: 'employee', isManagerOrAbove: false },
});
assert.deepEqual(confirmed.requested, [CONFIRM], 'identity and memberships cost one request');
const rendered = await observe(() =>
  as(employee, () =>
    withReadRequest(new Request('http://localhost/'), async () => {
      const user = await getAuthenticatedUser();
      assert.equal(user?.email, employee.email);
      return getCachedMemberships(employee.id);
    }),
  ),
);
assert.deepEqual(
  rendered.answer.map(({ orgId }) => orgId),
  [organizationId],
);
assert.deepEqual(rendered.requested, [CONFIRM], 'a page pays one request too');

// 3. A foreign organization is refused, in both directions.
for (const [person, organization] of [
  [employee, foreignOrganizationId],
  [foreigner, organizationId],
] as const) {
  const foreign = await observe(() => as(person, () => resolveActionContextFor(organization)));
  assert.deepEqual(foreign.answer, { success: false, error: 'not_a_member' });
}

// 4. The function fails: Auth decides, the person keeps working, and the failure is logged without personal data.
for (const failure of [connectionLost, serverError]) {
  const fallback = await observe(() => as(employee, () => resolveActionContextFor(organizationId)), {
    [CONFIRM]: failure,
  });
  assert.equal(fallback.answer.success, true);
  assert.ok(fallback.requested.includes(AUTH_USER), 'Auth decides when the function fails');
  const lines = fallback.logged.join('\n');
  assert.match(lines, /Caller confirmation failed/);
  for (const secret of [employee.id, employee.email, organizationId, 'eyJ', 'column gone']) {
    assert.ok(!lines.includes(secret), 'the log line carries only a classification');
  }
}
const refusedAfterFailure = await observe(identity(signedOut), { [CONFIRM]: serverError });
assert.equal(refusedAfterFailure.answer, null, 'a failing function gives a signed-out session no access');

// 5. Neither check completes: a failure, never signed out and never access.
for (const failure of [connectionLost, serverError]) {
  await assert.rejects(
    observe(identity(employee), { [CONFIRM]: failure, [AUTH_USER]: failure }),
    AuthUnavailableError,
  );
}
await assert.rejects(
  observe(identity(signedOut), { [AUTH_USER]: connectionLost }),
  AuthUnavailableError,
  'an unconfirmed caller whose Auth check fails is a failure, not signed out',
);

// 6. A signed-out session: the function does not confirm it, and Auth's refusal decides.
const afterSignOut = await observe(identity(signedOut));
assert.equal(afterSignOut.answer, null);
assert.deepEqual(afterSignOut.requested.slice(0, 2), [CONFIRM, AUTH_USER]);
assert.equal(await cookieJars.run(new Map(), async () => getAuthenticatedUser()), null, 'no session at all');

// 7. Two people at once each get their own identity and organization.
const together = await Promise.all(
  Array.from({ length: 20 }, (_, index) => {
    const person = index % 2 === 0 ? employee : foreigner;
    return as(person, async () => {
      const user = await getAuthenticatedUser();
      const memberships = user ? await getCachedMemberships(user.id, user) : [];
      return { expected: person.id, actual: user?.id, organizations: memberships.map(({ orgId }) => orgId) };
    });
  }),
);
for (const { expected, actual, organizations } of together) {
  assert.equal(actual, expected);
  assert.deepEqual(organizations, [expected === employee.id ? organizationId : foreignOrganizationId]);
}

// 8. An expired access token is refreshed first, then confirmed.
const refreshed = await observe(() =>
  as(
    { ...employee, session: { ...employee.session, expires_at: 1 } },
    async () => (await getAuthenticatedUser())?.id,
  ),
);
assert.equal(refreshed.answer, employee.id);
assert.deepEqual(refreshed.requested, ['/auth/v1/token', CONFIRM]);

// 9. Suspension and removal count from the next request on.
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
  const seen = await observe(() => as(employee, () => resolveActionContextFor(organizationId)));
  assert.deepEqual(seen.requested, [CONFIRM], 'the answer came from the function, not from the fallback');
  return seen.answer.success ? 'member' : seen.answer.error;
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
