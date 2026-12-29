import { describe, expect, test } from 'bun:test';
import type { Auth, RefreshResult } from './auth';
import {
  ANNA,
  BEN,
  memoryVault,
  meOf,
  OTHER_ORGANIZATION,
  scriptedAuth,
  settled,
  signedOut,
  tokensOf,
} from './fixtures';
import { createSession, type Binding } from './session';
import { createSessionStore, type Vault } from './session-store';

function phoneWith(answers: Partial<Auth>, failing: Partial<Vault> = {}) {
  const { phone, vault } = memoryVault();
  // `failing` is read at each use, so a test can heal the phone.
  const store = createSessionStore({
    ...vault,
    deleteKey: () => (failing.deleteKey ?? vault.deleteKey)(),
    deleteFile: () => (failing.deleteFile ?? vault.deleteFile)(),
    writeFile: (bytes) => (failing.writeFile ?? vault.writeFile)(bytes),
  });
  const { auth, calls } = scriptedAuth({
    signIn: async (email) => ({
      kind: 'session',
      tokens: email.startsWith('ben') ? tokensOf(BEN, 'ben') : tokensOf(ANNA, 'anna'),
    }),
    ...answers,
  });
  return { phone, store, calls, session: createSession({ store, auth }) };
}
function liveBinding(session: ReturnType<typeof createSession>): Binding {
  const binding = session.binding();
  if (!binding) throw new Error('Nobody is signed in.');
  return binding;
}

async function tokenOf(session: ReturnType<typeof createSession>): Promise<string> {
  const access = await session.accessToken(liveBinding(session));
  if (access.kind !== 'token') throw new Error(`No token: ${access.kind}`);
  return access.token;
}

describe('the session', () => {
  test('a start opens with the kept session, and without one with the sign-in screen', async () => {
    const { session, store } = phoneWith({});
    await store.save({ ...tokensOf(ANNA, 'anna'), organizationId: null, me: null }, 'new');
    expect(session.state()).toEqual({ status: 'loading' });
    await session.restore();
    expect(session.state()).toEqual({ status: 'signedIn', check: 'restored' });
    expect(session.binding()?.userId).toBe(ANNA);

    const empty = phoneWith({}).session;
    await empty.restore();
    expect(empty.state()).toEqual(signedOut());
  });

  test('a refused sign-in keeps nothing, and a session the phone cannot store is ended again', async () => {
    const refused = phoneWith({ signIn: async () => ({ kind: 'wrong_credentials' }) });
    expect(await refused.session.signIn('anna@example.test', 'x')).toBe('wrong_credentials');
    expect(refused.session.binding()).toBeNull();
    expect(refused.phone).toEqual({ key: null, file: null });

    const { vault } = memoryVault();
    const { auth, calls } = scriptedAuth({
      signIn: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'anna') }),
    });
    const store = createSessionStore({ ...vault, writeKey: () => Promise.reject(new Error('full')) });
    const session = createSession({ store, auth });
    expect(await session.signIn('anna@example.test', 'x')).toBe('failed');
    expect(session.binding()).toBeNull();
    expect(calls).toContain('revoke access-anna');
  });

  test('signing out works without signal: the phone forgets first, then the server hears it', async () => {
    const { session, phone, calls } = phoneWith({});
    await session.signIn('anna@example.test', 'x');
    expect(phone.file).not.toBeNull();
    session.signOutHere();
    expect(session.state()).toEqual(signedOut());
    await settled();
    expect(phone).toEqual({ key: null, file: null });
    expect(calls.at(-1)).toBe('revoke access-anna');
  });

  test('a wipe that fails says so, and a tap or the return to the app repeats it', async () => {
    const stuck = () => Promise.reject(new Error('busy'));
    for (const reason of [null, 'forbidden'] as const)
      for (const again of ['tap', 'return'] as const) {
        const failing: Partial<Vault> = { deleteKey: stuck, deleteFile: stuck };
        const { session, phone } = phoneWith({}, failing);
        const repeat = async () => {
          if (again === 'tap') return session.wipe();
          session.setForeground(false);
          session.setForeground(true);
          await settled();
        };
        await session.signIn('anna@example.test', 'x');
        if (reason) session.end(liveBinding(session), reason);
        else session.signOutHere();
        // The app closes at once, before the phone answers.
        expect(session.state()).toEqual(signedOut(reason));
        await settled();
        expect(session.state()).toEqual({ status: 'signedOut', reason, wipeFailed: true });
        await repeat();
        expect(session.state()).toEqual({ status: 'signedOut', reason, wipeFailed: true });
        delete failing.deleteKey;
        delete failing.deleteFile;
        await repeat();
        expect(session.state()).toEqual(signedOut(reason));
        expect(phone).toEqual({ key: null, file: null });
      }
  });

  test('repeating a failed wipe never deletes the session of the next person', async () => {
    const stuck = () => Promise.reject(new Error('busy'));
    const failing: Partial<Vault> = { deleteKey: stuck, deleteFile: stuck };
    const { session, store } = phoneWith({}, failing);
    await session.signIn('anna@example.test', 'x');
    session.signOutHere();
    await settled();
    delete failing.deleteKey;
    delete failing.deleteFile;
    const next = session.signIn('ben@example.test', 'x');
    await Promise.resolve();
    await Promise.all([next, session.wipe()]);
    await session.wipe();
    expect(session.state()).toEqual({ status: 'signedIn', check: 'entering' });
    expect((await store.load())?.userId).toBe(BEN);
  });

  test('refresh stops in the background and goes on in the foreground', async () => {
    const { session, calls } = phoneWith({
      signIn: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'old', 10) }),
      refresh: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'new') }),
    });
    await session.signIn('anna@example.test', 'x');
    const binding = liveBinding(session);
    session.setForeground(false);
    expect(await session.accessToken(binding)).toEqual({ kind: 'failed' });
    expect(calls).not.toContain('refresh refresh-old');
    session.setForeground(true);
    expect(await session.accessToken(binding)).toEqual({ kind: 'token', token: 'access-new' });
    expect(session.state().status).toBe('signedIn');
  });

  test('two requests share one renewal, and a restart finds the renewed session', async () => {
    const { session, store, calls } = phoneWith({
      signIn: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'old', 10) }),
      refresh: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'new') }),
    });
    await session.signIn('anna@example.test', 'x');
    const binding = liveBinding(session);
    await Promise.all([session.accessToken(binding), session.accessToken(binding)]);
    // The server refused the old token after another request had renewed it.
    expect(await session.accessToken(binding, 'access-old')).toEqual({ kind: 'token', token: 'access-new' });
    expect(calls.filter((call) => call.startsWith('refresh'))).toEqual(['refresh refresh-old']);
    await settled();
    expect((await store.load())?.refreshToken).toBe('refresh-new');
  });

  test('only a session that Supabase Auth ended is wiped: no signal or a fault keeps it', async () => {
    for (const kind of ['offline', 'failed'] as const) {
      const { session, phone } = phoneWith({
        signIn: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'old', 10) }),
        refresh: async () => ({ kind }),
      });
      await session.signIn('anna@example.test', 'x');
      expect(await session.accessToken(liveBinding(session))).toEqual({ kind });
      expect(session.state().status).toBe('signedIn');
      expect(phone.file).not.toBeNull();
    }
    const { session, phone } = phoneWith({
      signIn: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'old', 10) }),
      refresh: async () => ({ kind: 'rejected' }),
    });
    await session.signIn('anna@example.test', 'x');
    expect(await session.accessToken(liveBinding(session))).toEqual({ kind: 'ended' });
    expect(session.state()).toEqual(signedOut('expired'));
    await settled();
    expect(phone).toEqual({ key: null, file: null });
  });

  test('a renewal that ends after the sign-out neither returns the session nor reaches the next person', async () => {
    const held = Promise.withResolvers<RefreshResult>();
    const { session, store } = phoneWith({
      signIn: async (email) => ({
        kind: 'session',
        tokens: email.startsWith('ben') ? tokensOf(BEN, 'ben') : tokensOf(ANNA, 'anna', 10),
      }),
      refresh: () => held.promise,
    });
    await session.signIn('anna@example.test', 'x');
    const waiting = session.accessToken(liveBinding(session));
    session.signOutHere();
    await session.signIn('ben@example.test', 'x');
    held.resolve({ kind: 'session', tokens: tokensOf(ANNA, 'late') });
    expect(await waiting).toEqual({ kind: 'ended' });
    expect(await session.accessToken(liveBinding(session))).toEqual({ kind: 'token', token: 'access-ben' });
    await settled();
    expect((await store.load())?.userId).toBe(BEN);
  });

  test('a session the phone cannot store as it is asks for a sign-in at the next start', async () => {
    const changes: [string, (session: ReturnType<typeof createSession>) => Promise<unknown> | void][] = [
      // The stored refresh token is used up.
      ['renewal', (session) => session.accessToken(liveBinding(session), 'access-anna')],
      // The stored session would accept any organization.
      ['organization', (session) => session.checked(liveBinding(session), meOf(ANNA))],
    ];
    for (const [name, change] of changes) {
      const failing: Partial<Vault> = {};
      const { session, store } = phoneWith(
        { refresh: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'new') }) },
        failing,
      );
      const atNextStart = async () => {
        await settled();
        const next = createSession({ store, auth: scriptedAuth({}).auth });
        await next.restore();
        return next.state();
      };
      await session.signIn('anna@example.test', 'x');
      failing.writeFile = () => Promise.reject(new Error('full'));
      await change(session);
      expect(await atNextStart(), name).toEqual(signedOut());
      expect(session.state().status, name).toBe('signedIn');
      // The next write that works keeps the session again.
      delete failing.writeFile;
      await session.accessToken(liveBinding(session), await tokenOf(session));
      expect(await atNextStart(), name).toEqual({ status: 'signedIn', check: 'restored' });
    }
  });

  test('a renewal that answers with another person’s tokens stores nothing and ends nothing', async () => {
    const { session, store } = phoneWith({
      signIn: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'old', 10) }),
      refresh: async () => ({ kind: 'session', tokens: tokensOf(BEN, 'ben') }),
    });
    await session.signIn('anna@example.test', 'x');
    expect(await session.accessToken(liveBinding(session))).toEqual({ kind: 'failed' });
    await settled();
    expect((await store.load())?.accessToken).toBe('access-old');
    expect(session.state().status).toBe('signedIn');
  });

  test('a binding ends with its session, its person and its organization', async () => {
    const { session } = phoneWith({});
    await session.signIn('anna@example.test', 'x');
    session.checked(liveBinding(session), meOf(ANNA));
    const first = liveBinding(session);
    expect(session.isLive(first)).toBe(true);
    expect(session.isLive({ ...first, organizationId: OTHER_ORGANIZATION })).toBe(false);
    expect(session.isLive({ ...first, userId: BEN })).toBe(false);
    session.signOutHere();
    await session.signIn('anna@example.test', 'x');
    session.checked(liveBinding(session), meOf(ANNA));
    expect(session.isLive(first)).toBe(false);
    // What an old request still wants to say about its session is void too.
    session.end(first, 'forbidden');
    session.checked(first, 'offline');
    expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
  });
});

test('a report question expires on a switch, a new sign-in of the same person or an update block', async () => {
  const { session } = phoneWith({});
  const enter = async () => {
    await session.signIn('anna@example.test', 'x');
    session.checked(liveBinding(session), meOf(ANNA));
  };
  await enter();
  const first = session.bindQuestion();
  expect(first()).toBe(true);
  session.choose(liveBinding(session), meOf(ANNA, OTHER_ORGANIZATION));
  session.choose(liveBinding(session), meOf(ANNA));
  expect(first()).toBe(false);
  const second = session.bindQuestion();
  session.signOutHere();
  await enter();
  expect(second()).toBe(false);
  const third = session.bindQuestion();
  session.checked(liveBinding(session), 'outdated');
  expect(third()).toBe(false);
  session.checked(liveBinding(session), meOf(ANNA));
  expect(third()).toBe(false);
  expect(session.bindQuestion()()).toBe(true);
});
