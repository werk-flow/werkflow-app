// Actual proxy with only the Supabase session read replaced: an Auth service
// that cannot refresh the token is neither a signed-out visitor nor a redirect.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { AuthApiError, AuthRetryableFetchError, type AuthError } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';

type SessionAnswer = { session: { access_token: string } | null; error: AuthError | null; throws?: unknown };
let answer: SessionAnswer = { session: null, error: null };
const logged: string[] = [];
console.error = (...parts: unknown[]) => {
  logged.push(parts.map((part) => JSON.stringify(part)).join(' '));
};
mock.module('@/lib/env/public', () => ({
  getSupabaseUrl: () => 'http://auth.internal',
  getSupabasePublishableKey: () => 'publishable',
}));
mock.module('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: {
      getSession: async () => {
        if ('throws' in answer) throw answer.throws;
        return { data: { session: answer.session }, error: answer.error };
      },
    },
  }),
}));
const { proxy } = await import('../../../proxy');

async function locationFor(
  path: string,
  next: SessionAnswer,
  headers: Record<string, string> = {},
): Promise<string | null> {
  answer = next;
  const response = await proxy(new NextRequest(`http://localhost${path}`, { headers }));
  const location = response.headers.get('location');
  return location ? new URL(location).pathname : null;
}

for (const path of ['/dashboard', '/auftraege/A-1', '/']) {
  // A valid session passes.
  assert.equal(await locationFor(path, { session: { access_token: 'token' }, error: null }), null);
  // No session, or a refresh Auth rejected, is a signed-out visitor.
  assert.equal(await locationFor(path, { session: null, error: null }), '/login');
  assert.equal(
    await locationFor(path, {
      session: null,
      error: new AuthApiError('revoked refresh', 400, 'refresh_token_not_found'),
    }),
    '/login',
  );
  // A refresh that could not complete passes to the layout's identity check.
  assert.equal(
    await locationFor(path, {
      session: null,
      error: new AuthRetryableFetchError('private gateway detail', 503),
    }),
    null,
  );
  assert.equal(
    await locationFor(path, {
      session: null,
      error: null,
      throws: new TypeError('fetch failed: http://auth.internal/secret-token'),
    }),
    null,
  );
}
// A page the person opens signed out travels to the sign-in as `next`, query included, and replaces the
// page's own query there. Only a navigation carries it: a read from a page that stays open, such as the
// one a sign-out leaves, must not hand its address to the next person.
async function signInUrlFor(path: string, mode?: string): Promise<string | null> {
  answer = { session: null, error: null };
  const headers: Record<string, string> = mode ? { 'sec-fetch-mode': mode } : {};
  const response = await proxy(new NextRequest(`http://localhost${path}`, { headers }));
  return response.headers.get('location');
}
for (const [path, location] of [
  ['/einstellungen/konto-sicherheit', '/login?next=%2Feinstellungen%2Fkonto-sicherheit'],
  ['/auftraege?tab=offen&q=a%26b', '/login?next=%2Fauftraege%3Ftab%3Doffen%26q%3Da%2526b'],
  ['/kunden?next=//evil.example', '/login?next=%2Fkunden%3Fnext%3D%2F%2Fevil.example'],
  // The start page carries nothing of its own; a `next` on it is the sign-in's, checked where it is used.
  ['/', '/login'],
  ['/?next=%2Fkunden', '/login?next=%2Fkunden'],
] as const) {
  assert.equal(await signInUrlFor(path, 'navigate'), `http://localhost${location}`);
}
for (const mode of [undefined, 'cors', 'same-origin', 'no-cors']) {
  assert.equal(await signInUrlFor('/kunden/K-1', mode), 'http://localhost/login');
  // Nor does a `next` that stands in the page's own query.
  assert.equal(await signInUrlFor('/kunden?next=%2Fauftraege', mode), 'http://localhost/login');
}
assert.equal(await signInUrlFor('/login', 'navigate'), null);

// The code step needs the address the signup left in its cookie; without it
// the visitor starts at the signup. An address in the URL counts for nothing.
// The guard does not treat an unavailable Auth service as signed out either.
assert.equal(await locationFor('/verify', { session: null, error: null }), '/signup');
assert.equal(
  await locationFor('/verify?email=max%40example.test', { session: null, error: null }),
  '/signup',
);
assert.equal(
  await locationFor(
    '/verify',
    { session: null, error: null },
    { cookie: 'verify_address=max%40example.test' },
  ),
  null,
);
assert.equal(
  await locationFor('/verify', {
    session: null,
    error: new AuthRetryableFetchError('network unavailable', 0),
  }),
  null,
);

// Logs carry the error name and status only.
assert.equal(logged.length, 7);
for (const line of logged) {
  assert.match(line, /"name":"(AuthRetryableFetchError|TypeError)"/);
  assert.doesNotMatch(line, /private gateway detail|secret-token|network unavailable/);
}
