// The stand-in server of the device flows gives the app's own session and client every answer the flows show.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { PASSWORD, startStandIn } from '../e2e/stand-in';
import { createFieldSyncClient } from './api/field-sync-client';
import { createAuth } from './session/auth';
import { memoryVault } from './session/fixtures';
import { createSession, type SessionState } from './session/session';
import { createSessionStore } from './session/session-store';
import { supabaseOf } from './variant';

let standIn: Awaited<ReturnType<typeof startStandIn>>;
beforeAll(async () => {
  standIn = await startStandIn();
});
afterAll(() => standIn.close());

/** The app of a person who just signed in with the right password. */
async function phoneOf(name: string) {
  const backend = supabaseOf('test');
  const session = createSession({
    store: createSessionStore(memoryVault().vault),
    auth: createAuth(backend),
  });
  await session.restore();
  const client = createFieldSyncClient({ session, backendUrl: backend.url });
  const result = await session.signIn(`${name}@example.com`, PASSWORD);
  await client.checkAccess();
  return { session, client, result };
}

test('each made-up person gets the answer their flow shows', async () => {
  const signedIn = (check: 'confirmed' | 'offline' | 'failed'): SessionState => ({
    status: 'signedIn',
    check,
  });
  const expected: Record<string, SessionState> = {
    monteur: signedIn('confirmed'),
    abgelaufen: signedIn('confirmed'),
    beendet: { status: 'signedOut', reason: 'expired' },
    gesperrt: { status: 'signedOut', reason: 'forbidden' },
    stoerung: signedIn('failed'),
    funkloch: signedIn('offline'),
    umleitung: signedIn('failed'),
  };
  for (const [name, state] of Object.entries(expected))
    expect((await phoneOf(name)).session.state(), name).toEqual(state);
  expect(standIn.redirects).toEqual({ sent: 1, followed: 0 });
});

test('a second try after a failed answer succeeds', async () => {
  for (const name of ['stoerung', 'funkloch']) {
    const { session, client } = await phoneOf(name);
    await fetch(`${supabaseOf('test').url}/stand-in/network?connected=true`);
    await client.checkAccess();
    expect(session.state(), name).toEqual({ status: 'signedIn', check: 'confirmed' });
  }
});

test('a wrong password and a sign-in without network stay signed out', async () => {
  const { session, result } = await phoneOf('offline');
  expect(result).toBe('offline');
  expect(await session.signIn('monteur@example.com', 'falsch')).toBe('wrong_credentials');
  expect(session.state()).toEqual({ status: 'signedOut', reason: null });
});
