// The stand-in server of the device flows gives the app's own session and client every answer the flows show.
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { PASSWORD, passwordDifference, startStandIn } from '../e2e/stand-in';
import { FIELD_SYNC_TODAY_PATH } from '@werkflow/contracts/today';
import { createFieldSyncClient } from './api/field-sync-client';
import { createAuth } from './session/auth';
import { memoryVault, signedOut } from './session/fixtures';
import { createSession, type SessionState } from './session/session';
import { createSessionStore } from './session/session-store';
import { daySchema } from './store/day-schema';
import { supabaseOf } from './variant';

let standIn: Awaited<ReturnType<typeof startStandIn>>;
beforeAll(async () => {
  standIn = await startStandIn();
});
afterAll(() => standIn.close());

const network = (connected: boolean) =>
  fetch(`${supabaseOf('test').url}/stand-in/network?connected=${connected}`);
beforeEach(() => network(false));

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
    beendet: signedOut('expired'),
    gesperrt: signedOut('forbidden'),
    stoerung: signedIn('failed'),
    funkloch: signedIn('offline'),
    umleitung: signedIn('failed'),
  };
  for (const [name, state] of Object.entries(expected))
    expect((await phoneOf(name)).session.state(), name).toEqual(state);
  expect(standIn.redirects).toEqual({ sent: 1, followed: 0 });
});

const network = (connected: boolean) =>
  fetch(`${supabaseOf('test').url}/stand-in/network?connected=${connected}`);

test('a second try after a failed answer succeeds', async () => {
  for (const [name, first] of [
    ['stoerung', 'failed'],
    ['funkloch', 'offline'],
  ] as const) {
    await network(false);
    const { session, client } = await phoneOf(name);
    expect(session.state(), name).toEqual({ status: 'signedIn', check: first });
    await network(true);
    await client.checkAccess();
    expect(session.state(), name).toEqual({ status: 'signedIn', check: 'confirmed' });
  }
});

test('a person in two organizations changes between them, and not without signal', async () => {
  const [first, second] = ['10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002'];
  await network(true);
  const { session, client } = await phoneOf('zweibetriebe');
  expect(session.me()?.memberships.map(({ organizationId }) => organizationId)).toEqual([first, second]);
  expect(session.binding()?.organizationId).toBe(first);
  await network(false);
  expect(await client.chooseOrganization(second)).toBe('offline');
  expect(session.binding()?.organizationId).toBe(first);
  await network(true);
  expect(await client.chooseOrganization(second)).toBe('chosen');
  await client.checkAccess();
  expect(session.binding()?.organizationId).toBe(second);
  expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
});

test('the day belongs to the chosen organization and breaks off with the connection', async () => {
  await network(true);
  const { session, client } = await phoneOf('zweibetriebe');
  const jobs = async () => {
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    const answer = await client.request(binding, { path: FIELD_SYNC_TODAY_PATH }, daySchema);
    return answer.kind === 'ok' ? answer.value.assignments.length : answer.kind;
  };
  expect(await jobs()).toBe(2);
  await client.chooseOrganization('20000000-0000-4000-8000-000000000002');
  expect(await jobs()).toBe(0);
  await network(false);
  expect(await jobs()).toBe('offline');
});

test('a wrong password and a sign-in without network stay signed out', async () => {
  const { session, result } = await phoneOf('offline');
  expect(result).toBe('offline');
  expect(await session.signIn('monteur@example.com', 'falsch')).toBe('wrong_credentials');
  expect(session.state()).toEqual(signedOut());
});

test('the log says how a refused password differs, and never what was typed', () => {
  for (const [typed, difference] of [
    ['richtig-2026', '12 of 12 letters, wrong from letter 1, only upper or lower case'],
    ['Rcihtig-2026', '12 of 12 letters, wrong from letter 2, the same letters in another order'],
    ['Richtig-202', '11 of 12 letters, wrong from letter 12, other letters'],
    ['Richtig-20266', '13 of 12 letters, wrong from letter 13, other letters'],
    ['geheim', '6 of 12 letters, wrong from letter 1, other letters'],
  ] as const)
    expect(passwordDifference(typed)).toBe(difference);
});
