// The session cookie while Auth fails: the real proxy, server client and auth callback on the real
// @supabase/ssr and auth-js, with only `fetch` and the cookie stores replaced. A renewal Auth did not
// decide keeps the cookie; a rejection and a sign-out delete it; a renewed session replaces it.
import assert from 'node:assert/strict';
import { jest, mock } from 'bun:test';
import { createChunks, stringFromBase64URL, stringToBase64URL } from '@supabase/ssr';
import { NextRequest } from 'next/server';
import { AuthUnavailableError } from '@/lib/auth/identity-errors';

const NOW = Date.UTC(2026, 5, 15, 8);
const KEY = 'sb-auth-auth-token';
jest.useFakeTimers({ now: NOW });
console.error = () => undefined;

/** The cookies of one browser; the clients below write into it as the browser would. */
let jar = new Map<string, string>();
function store(name: string, value: string, expired: boolean): void {
  if (expired) jar.delete(name);
  else jar.set(name, value);
}
function storeHeader(cookie: string): void {
  const [pair = '', ...attributes] = cookie.split('; ');
  const split = pair.indexOf('=');
  const expired = attributes.some((part) => /^(max-age=0|expires=thu, 01 jan 1970.*)$/i.test(part));
  store(pair.slice(0, split), decodeURIComponent(pair.slice(split + 1)), expired);
}
const cookieHeader = () => [...jar].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('; ');

mock.module('server-only', () => ({}));
mock.module('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: ({ name, value, maxAge }: { name: string; value: string; maxAge?: number }) =>
      store(name, value, maxAge === 0),
  }),
}));
mock.module('next/cache', () => ({ revalidateTag: () => undefined }));
mock.module('@/lib/data/cached', () => ({ CACHE_TAGS: {} }));
mock.module('@/lib/org/cookies', () => ({ CURRENT_ORG_COOKIE: 'current_org', CURRENT_ORG_MAX_AGE: 60 }));
mock.module('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => ({}) }));
mock.module('@/lib/env/public', () => ({
  getSupabaseUrl: () => 'http://auth.internal',
  getSupabasePublishableKey: () => 'publishable',
}));

function session(name: string, expiresAt: number, padding = 0) {
  return {
    access_token: `${name}-access`,
    refresh_token: `${name}-refresh`,
    expires_at: Math.floor(expiresAt / 1000),
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: name, user_metadata: { padding: 'x'.repeat(padding) } },
  };
}
/** Puts a session into the jar as @supabase/ssr stores it; one with `padding` needs several cookies. */
function signIn(expiresAt: number, padding = 0): Map<string, string> {
  const value = `base64-${stringToBase64URL(JSON.stringify(session('old', expiresAt, padding)))}`;
  jar = new Map([['theme', 'dark'], ...createChunks(KEY, value).map((c) => [c.name, c.value] as const)]);
  return new Map(jar);
}
const sessionCookies = () => [...jar.keys()].filter((name) => name.startsWith(KEY));
function holdsNewSession(): boolean {
  const value = sessionCookies()
    .map((name) => jar.get(name))
    .join('');
  return stringFromBase64URL(value.slice('base64-'.length)).includes('"new-access"');
}

type Answer = 'no connection' | { status: number; body?: string; version?: boolean };
let renewal: Answer = { status: 500 };
let renewals = 0;
async function answerRequest(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.pathname.startsWith('/rest/v1/')) return Response.json([]);
  if (url.pathname === '/auth/v1/logout') return new Response(null, { status: 204 });
  assert.equal(`${url.pathname}${url.search}`, '/auth/v1/token?grant_type=refresh_token');
  renewals += 1;
  if (renewal === 'no connection') throw new TypeError('fetch failed');
  return new Response(renewal.body ?? '', {
    status: renewal.status,
    headers: renewal.version === false ? {} : { 'x-supabase-api-version': '2024-01-01' },
  });
}
globalThis.fetch = Object.assign(answerRequest, { preconnect: fetch.preconnect });

/** Awaits `work` and lets the library's waits between its attempts pass at once. */
async function settle<T>(work: Promise<T>): Promise<T> {
  let done = false;
  const markDone = () => {
    done = true;
  };
  void work.then(markDone, markDone);
  while (!done) {
    for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    jest.advanceTimersByTime(200);
  }
  return work;
}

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

const refusal = (code: string) => JSON.stringify({ code, message: 'provider detail' });
const undecided: Record<string, Answer> = {
  'rate limit': { status: 429, body: refusal('over_request_rate_limit') },
  'server error': { status: 500, body: refusal('unexpected_failure') },
  'server error without JSON': { status: 500, body: '<html>' },
  'gateway refusal without a code': { status: 401, body: '{"message":"Invalid API key"}' },
  'a code Auth did not sign with its version': {
    status: 400,
    body: refusal('refresh_token_not_found'),
    version: false,
  },
  'gateway outage': { status: 503, body: refusal('unavailable') },
  'no connection': 'no connection',
};
const rejected: Record<string, Answer> = {
  'unknown token': { status: 400, body: refusal('refresh_token_not_found') },
  'used token': { status: 400, body: refusal('refresh_token_already_used') },
  'ended session': { status: 403, body: refusal('session_not_found') },
  'banned person, older answer': { status: 403, body: '{"error_code":"user_banned"}', version: false },
};

for (const [path, read] of Object.entries(paths)) {
  for (const padding of [0, 6000]) {
    const label = `${path}, ${padding ? 'several cookies' : 'one cookie'}`;
    for (const [name, answer] of Object.entries(undecided)) {
      const before = signIn(NOW - 60_000, padding);
      renewal = answer;
      renewals = 0;
      assert.equal(await settle(read()), 'unavailable', `${label}: ${name}`);
      // The proxy builds one client and the action two; auth-js asks again only after an outage of the gateway.
      if (answer !== 'no connection' && answer.status !== 503) {
        assert.equal(renewals, path === 'proxy' ? 1 : 2, `${label}: ${name} is asked once per client`);
      }
      assert.deepEqual(jar, before, `${label}: ${name} changes no cookie`);
    }
    for (const [name, answer] of Object.entries(rejected)) {
      signIn(NOW - 60_000, padding);
      renewal = answer;
      assert.equal(await settle(read()), 'signed out', `${label}: ${name}`);
      assert.deepEqual([...jar], [['theme', 'dark']], `${label}: ${name} deletes the session`);
    }
    // The renewed session needs one cookie; the surplus cookies of the old one go with it.
    signIn(NOW - 60_000, padding);
    renewals = 0;
    renewal = { status: 200, body: JSON.stringify(session('new', NOW + 86_400_000)) };
    assert.equal(await settle(read()), 'signed in', `${label}: renewal`);
    assert.deepEqual(sessionCookies(), [KEY], `${label}: the renewed session is stored`);
    assert.equal(renewals, 1, `${label}: the stored session needs no second renewal`);
  }
}

// A sign-out deletes the cookie.
for (const padding of [0, 6000]) {
  signIn(NOW + 86_400_000, padding);
  const server = await createSupabaseServerClient();
  assert.equal((await settle(server.auth.signOut({ scope: 'local' }))).error, null);
  assert.deepEqual([...jar], [['theme', 'dark']], 'server sign-out');

  signIn(NOW + 86_400_000, padding);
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
  assert.deepEqual([...jar], [['theme', 'dark']], 'auth callback sign-out');
}
process.exit(0);
