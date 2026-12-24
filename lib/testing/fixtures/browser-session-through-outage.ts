// The browser's session while Auth fails: the real browser client (`lib/supabase/client.ts`) in a visible tab
// with its own renewals and Realtime's token reads, with only `fetch`, the clock and `document` replaced.
import assert from 'node:assert/strict';
import {
  EXPIRED,
  VALID,
  auth,
  browser,
  cookieHeader,
  holdRenewals,
  holdsNewSession,
  lateRenewal,
  passTime,
  rejected,
  renewed,
  sessionCookies,
  settle,
  signIn,
  storeHeader,
  undecided,
} from './auth-outage-world';

const page = {
  get cookie() {
    return cookieHeader();
  },
  set cookie(cookie: string) {
    storeHeader(cookie);
  },
  visibilityState: 'visible',
};
const tab = { document: page, location: { href: 'http://localhost/' }, addEventListener: () => undefined };
Object.assign(globalThis, { document: page, window: tab });

const { createSupabaseBrowserClient } = await import('@/lib/supabase/client');
const client = createSupabaseBrowserClient();
let events: string[] = [];
// eslint-disable-next-line no-restricted-syntax -- the fixture records the events a session's end would send
client.auth.onAuthStateChange((event) => void events.push(event));
await passTime(1_000);

const TEN_MINUTES = 600_000;
/** An outage of ten minutes in which Realtime reads the token once a minute; returns the renewals asked. */
async function outage(name: string, answer: (typeof undecided)[string], padding: number): Promise<number> {
  const before = signIn(EXPIRED, padding);
  auth.renewal = answer;
  auth.renewals = 0;
  events = [];
  for (let passed = 0; passed < TEN_MINUTES; passed += 60_000) {
    void client.realtime.setAuth();
    await passTime(60_000);
  }
  const asked = auth.renewals;
  assert.deepEqual(browser.jar, before, `${name} changes no cookie`);
  assert.deepEqual(events, [], `${name} ends no session`);

  // Auth answers again: the tab renews by itself.
  auth.renewal = renewed;
  await passTime(60_000);
  assert.ok(holdsNewSession(), `${name}: the renewal after it is stored`);
  assert.deepEqual(events, ['TOKEN_REFRESHED'], name);
  // Whole half minutes, so that the tab's next round starts every outage at the same point.
  const reading = client.auth.getSession();
  await passTime(30_000);
  assert.equal((await reading).data.session?.access_token, 'new-access', name);
  return asked;
}

for (const padding of [0, 6000]) {
  const { 'gateway outage': gateway, 'no connection': offline, ...others } = undecided;
  assert.ok(gateway && offline);
  const expected = await outage('gateway outage', gateway, padding);
  assert.ok(expected > 0);
  assert.equal(await outage('no connection', offline, padding), expected);
  for (const [name, answer] of Object.entries(others)) {
    assert.equal(await outage(name, answer, padding), expected, `${name} is asked as often as a real 503`);
  }

  for (const [name, answer] of Object.entries(rejected)) {
    signIn(EXPIRED, padding);
    auth.renewal = answer;
    auth.renewals = 0;
    events = [];
    await passTime(60_000);
    assert.deepEqual([...browser.jar], [['theme', 'dark']], `${name} deletes the session`);
    assert.deepEqual(events, ['SIGNED_OUT'], name);
    assert.equal(auth.renewals, 1, `${name} is asked once`);
  }

  // The stored session is replaced while a renewal is under way, before or after Auth answers it.
  for (const [name, late] of [
    ['success', lateRenewal],
    ['rejection', rejected['used token']],
    ['rate limit', undecided['rate limit']],
  ] as const) {
    assert.ok(late);
    for (const inFlight of [true, false]) {
      const label = `${name}, ${inFlight ? 'in flight' : 'between two attempts'}`;
      signIn(EXPIRED, padding);
      auth.renewal = inFlight ? late : { status: 429 };
      auth.renewals = 0;
      const release = inFlight ? holdRenewals() : () => undefined;
      const reading = client.auth.getSession();
      await passTime(1_000);
      const sent = auth.renewals;
      assert.ok(sent > 0, label);
      auth.other = renewed;
      const signedIn = await client.auth.signInWithPassword({
        email: 'b@example.test',
        password: 'fixture-only',
      });
      assert.equal(signedIn.error, null, label);
      const replaced = new Map(browser.jar);
      events = [];
      auth.renewal = late;
      release();
      await passTime(3_000);
      assert.deepEqual(browser.jar, replaced, `${label}: the new session stays`);
      assert.ok(!events.includes('SIGNED_OUT'), label);
      assert.equal((await reading).data.session?.user.id, 'new', `${label}: the reader gets the new session`);
      assert.equal(auth.renewals, sent, `${label}: the replaced token is not sent again`);
    }
  }

  // A sign-out elsewhere during a renewal: nothing comes back.
  signIn(EXPIRED, padding);
  auth.renewal = lateRenewal;
  const release = holdRenewals();
  const reading = client.auth.getSession();
  await passTime(1_000);
  sessionCookies().forEach((name) => browser.jar.delete(name));
  release();
  assert.equal((await settle(reading)).data.session, null);
  assert.deepEqual([...browser.jar], [['theme', 'dark']], 'nothing comes back after a sign-out');

  signIn(VALID, padding);
  events = [];
  assert.equal((await settle(client.auth.signOut({ scope: 'local' }))).error, null);
  assert.deepEqual([...browser.jar], [['theme', 'dark']], 'sign-out');
  assert.deepEqual(events, ['SIGNED_OUT']);
}

// A sign-in and the code step read Auth's own answer: their messages depend on it.
const limit = undecided['rate limit'];
assert.ok(limit);
auth.other = limit;
for (const attempt of [
  client.auth.signInWithPassword({ email: 'max@example.test', password: 'fixture-only' }),
  client.auth.verifyOtp({ email: 'max@example.test', token: '123456', type: 'email' }),
]) {
  const { error } = await settle(attempt);
  assert.equal(error?.status, 429);
  assert.equal(error.code, 'over_request_rate_limit');
  assert.equal(error.message, 'provider detail');
}
assert.deepEqual(sessionCookies(), []);
process.exit(0);
