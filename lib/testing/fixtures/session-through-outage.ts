// The session cookie while Auth fails: the real proxy, server client and auth callback on the real
// @supabase/ssr and auth-js, with only `fetch` and the cookie stores replaced. A renewal Auth did not
// decide keeps the cookie; a rejection and a sign-out delete it; a renewed session replaces it.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { NextRequest } from 'next/server';
import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import {
  KEY,
  EXPIRED,
  VALID,
  auth,
  browser,
  cookieHeader,
  holdsNewSession,
  rejected,
  renewed,
  sessionCookies,
  settle,
  signIn,
  store,
  storeHeader,
  undecided,
} from './auth-outage-world';

mock.module('server-only', () => ({}));
mock.module('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (browser.jar.has(name) ? { name, value: browser.jar.get(name) } : undefined),
    getAll: () => [...browser.jar].map(([name, value]) => ({ name, value })),
    set: ({ name, value, maxAge }: { name: string; value: string; maxAge?: number }) =>
      store(name, value, maxAge === 0),
  }),
}));
mock.module('next/cache', () => ({ revalidateTag: () => undefined }));
mock.module('@/lib/data/cached', () => ({ CACHE_TAGS: {} }));
mock.module('@/lib/org/cookies', () => ({ CURRENT_ORG_COOKIE: 'current_org', CURRENT_ORG_MAX_AGE: 60 }));
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => ({}) }));

const { proxy } = await import('../../../proxy');
const { createSupabaseServerClient, getSupabaseServerSession } = await import('@/lib/supabase/server');
const { POST } = await import('@/app/auth/callback/route');

type Verdict = 'signed in' | 'signed out' | 'unavailable';

/** Opens a page and follows the proxy's redirects, as the browser does. */
async function throughProxy(): Promise<Verdict> {
  let url = 'http://localhost/dashboard';
  for (;;) {
    const response = await proxy(new NextRequest(url, { headers: { cookie: cookieHeader() } }));
    response.headers.getSetCookie().forEach(storeHeader);
    const location = response.headers.get('location');
    if (location) {
      url = location;
      continue;
    }
    // The page behind the proxy reads the cookies the browser holds; a deleted one arrives empty.
    const forwarded = (response.headers.get('x-middleware-request-cookie') ?? '').split('; ');
    assert.deepEqual(
      forwarded.filter((cookie) => !cookie.endsWith('=')).sort(),
      cookieHeader().split('; ').sort(),
    );
    if (new URL(url).pathname === '/login') return 'signed out';
    return holdsNewSession() ? 'signed in' : 'unavailable';
  }
}
/** A Server Action that reads a table before a second client of the same request checks the session. */
async function throughServerClient(): Promise<Verdict> {
  await (await createSupabaseServerClient()).from('jobs').select('id');
  try {
    return (await getSupabaseServerSession()).session ? 'signed in' : 'signed out';
  } catch (error) {
    assert.ok(error instanceof AuthUnavailableError);
    return 'unavailable';
  }
}
const paths = { proxy: throughProxy, server: throughServerClient };

for (const [path, read] of Object.entries(paths)) {
  for (const padding of [0, 6000]) {
    const label = `${path}, ${padding ? 'several cookies' : 'one cookie'}`;
    for (const [name, answer] of Object.entries(undecided)) {
      const before = signIn(EXPIRED, padding);
      auth.renewal = answer;
      auth.renewals = 0;
      assert.equal(await settle(read()), 'unavailable', `${label}: ${name}`);
      // The proxy builds one client and the action two; auth-js asks again only after an outage of the gateway.
      if (answer !== 'no connection' && answer.status !== 503) {
        assert.equal(auth.renewals, path === 'proxy' ? 1 : 2, `${label}: ${name} is asked once per client`);
      }
      assert.deepEqual(browser.jar, before, `${label}: ${name} changes no cookie`);
    }
    for (const [name, answer] of Object.entries(rejected)) {
      signIn(EXPIRED, padding);
      auth.renewal = answer;
      assert.equal(await settle(read()), 'signed out', `${label}: ${name}`);
      assert.deepEqual([...browser.jar], [['theme', 'dark']], `${label}: ${name} deletes the session`);
    }
    // The renewed session needs one cookie; the surplus cookies of the old one go with it.
    signIn(EXPIRED, padding);
    auth.renewals = 0;
    auth.renewal = renewed;
    assert.equal(await settle(read()), 'signed in', `${label}: renewal`);
    assert.deepEqual(sessionCookies(), [KEY], `${label}: the renewed session is stored`);
    assert.equal(auth.renewals, 1, `${label}: the stored session needs no second renewal`);
  }
}

// A sign-out deletes the cookie.
for (const padding of [0, 6000]) {
  signIn(VALID, padding);
  const server = await createSupabaseServerClient();
  assert.equal((await settle(server.auth.signOut({ scope: 'local' }))).error, null);
  assert.deepEqual([...browser.jar], [['theme', 'dark']], 'server sign-out');

  // The guard drops only the deletion of the undecided renewal, not that of a sign-out after it.
  signIn(EXPIRED, padding);
  auth.renewal = { status: 429 };
  const limited = await createSupabaseServerClient();
  assert.ok((await settle(limited.auth.getSession())).error);
  assert.equal((await settle(limited.auth.signOut({ scope: 'local' }))).error, null);
  assert.deepEqual([...browser.jar], [['theme', 'dark']], 'server sign-out after a rate limit');

  signIn(VALID, padding);
  const response = await settle(
    POST(
      new NextRequest('http://localhost/auth/callback', {
        method: 'POST',
        headers: {
          cookie: cookieHeader(),
          'content-type': 'application/json',
          'sec-fetch-site': 'same-origin',
        },
        body: JSON.stringify({ event: 'SIGNED_OUT', session: null }),
      }),
    ),
  );
  response.headers.getSetCookie().forEach(storeHeader);
  assert.deepEqual([...browser.jar], [['theme', 'dark']], 'auth callback sign-out');
}
process.exit(0);
