import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';

// When `confirm_caller` may be asked at all (lib/auth/caller-confirmation.ts):
// only while the Auth version last read is one it was compared with, and no
// older than five minutes. tests/audit/security/caller-identity.spec.ts drives
// the function itself against a running stack.

type Answer = { status: number; body: unknown } | 'lost' | 'held';
let versionAnswer: Answer = 'lost';
let versionReads = 0;
const held: Array<() => void> = [];
let session: { access_token: string } | null = { access_token: 'token' };
let functionCalls = 0;

mock.module('server-only', () => ({}));
mock.module('@/lib/env/public', () => ({
  getSupabaseUrl: () => 'http://auth.internal',
  getSupabasePublishableKey: () => 'publishable',
}));
mock.module('@/lib/supabase/fetch-with-timeout', () => ({
  fetchWithTimeout: async (url: string) => {
    assert.equal(url, 'http://auth.internal/auth/v1/health');
    versionReads += 1;
    const answer = versionAnswer;
    if (answer === 'lost') throw new TypeError('fetch failed');
    if (answer === 'held') {
      await new Promise<void>((resolve) => held.push(resolve));
      return Response.json({ version: 'v2.200.0' });
    }
    return Response.json(answer.body, { status: answer.status });
  },
}));
const logged: string[] = [];
console.error = (label: unknown, failure: unknown) =>
  void logged.push(`${String(label)} ${JSON.stringify(failure)}`);

const { createClient } = await import('@supabase/supabase-js');
const supabase = Object.assign(createClient('http://auth.internal', 'publishable'), {
  rpc: async () => {
    functionCalls += 1;
    return {
      data: { user: { id: 'caller', email: 'caller@example.invalid' }, memberships: [] },
      error: null,
    };
  },
});
supabase.auth.getSession = async () => Object({ data: { session }, error: null });

const { confirmCaller } = await import('@/lib/auth/caller-confirmation');
let now = Date.parse('2026-12-01T08:00:00Z');
const pass = (milliseconds: number): void => void setSystemTime(new Date((now += milliseconds)));
pass(0);

/** Asks once, then lets a version read that began beside the request finish. */
async function ask(): Promise<string> {
  const { outcome } = await confirmCaller(supabase, (userId, rows) => ({ userId, rows }));
  await new Promise((resolve) => setImmediate(resolve));
  return outcome;
}
const MINUTE = 60_000;
const listed: Answer = { status: 200, body: { version: 'v2.200.0' } };

session = null;
assert.equal(await ask(), 'unavailable');
assert.equal(versionReads, 0, 'a visitor without a session causes no version read');
session = { access_token: 'token' };

versionAnswer = 'held';
assert.equal(
  await ask(),
  'unavailable',
  'an unknown version asks Auth, and the request does not wait for the read',
);
assert.equal(await ask(), 'unavailable');
assert.equal(versionReads, 1, 'requests share one version read');
assert.equal(held.length, 1, 'the version read is still open');
held[0]?.();
await new Promise((resolve) => setImmediate(resolve));
assert.equal(await ask(), 'confirmed', 'a listed version uses the function');
assert.equal(functionCalls, 1);

versionAnswer = 'lost';
for (let minute = 1; minute < 5; minute += 1) {
  pass(MINUTE);
  assert.equal(
    await ask(),
    'confirmed',
    `a failed read leaves the version from ${minute} minutes ago in force`,
  );
}
assert.equal(versionReads, 5, 'one read a minute');
assert.equal(logged.filter((line) => line.startsWith('Auth version read failed')).length, 4);
pass(MINUTE);
assert.equal(await ask(), 'unavailable', 'a version five minutes old counts no more');

pass(MINUTE);
versionAnswer = { status: 503, body: {} };
assert.equal(await ask(), 'unavailable');
assert.equal(await ask(), 'unavailable', 'a refused version read keeps the function off');

pass(MINUTE);
versionAnswer = { status: 200, body: { release: 'v2.200.0' } };
await ask();
assert.equal(await ask(), 'unavailable', 'an answer without a version keeps the function off');

pass(MINUTE);
versionAnswer = listed;
await ask();
assert.equal(await ask(), 'confirmed', 'a later successful read switches the function on again');

versionAnswer = { status: 200, body: { version: 'v2.201.0' } };
functionCalls = 0;
for (let minute = 0; minute < 3; minute += 1) {
  pass(MINUTE);
  await ask();
  assert.equal(await ask(), 'unavailable', 'an unlisted version asks Auth from the read that finds it');
}
assert.equal(functionCalls, 1, 'only the request that started the read still used the function');
assert.deepEqual(
  logged.filter((line) => line.startsWith('Auth version not compared')),
  ['Auth version not compared with confirm_caller {"code":"v2.201.0"}'],
  'an unlisted version is logged once',
);
