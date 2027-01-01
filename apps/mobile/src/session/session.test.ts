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
    writeMark: () => (failing.writeMark ?? vault.writeMark)(),
    deleteMark: () => (failing.deleteMark ?? vault.deleteMark)(),
  });
  const { auth, calls } = scriptedAuth({
    signIn: async (email) => ({
      kind: 'session',
      tokens: email.startsWith('ben') ? tokensOf(BEN, 'ben') : tokensOf(ANNA, 'anna'),
    }),
    ...answers,
  });
  return { phone, vault, store, calls, session: createSession({ store, auth }) };
}
/** The app was killed and starts again on the same phone, whose parts answer again unless `failing` says otherwise. */
async function startAgain(vault: Vault, failing: Partial<Vault> = {}) {
  const session = createSession({
    store: createSessionStore({ ...vault, ...failing }),
    auth: scriptedAuth({ signIn: async () => ({ kind: 'session', tokens: tokensOf(BEN, 'ben') }) }).auth,
  });
  await session.restore();
  await settled();
  return session;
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
    expect(phone).toEqual({ key: null, file: null, mark: true });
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
        expect(phone).toEqual({ key: null, file: null, mark: true });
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
    expect(phone).toEqual({ key: null, file: null, mark: true });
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

describe('the mark of an ended session', () => {
  const never = () => new Promise<never>(() => undefined);
  const stuck = () => Promise.reject(new Error('busy'));
  const broken = () => {
    throw new Error('full');
  };
  const ends: Record<string, (session: ReturnType<typeof createSession>) => Promise<unknown> | void> = {
    'sign-out': (session) => session.signOutHere(),
    expired: (session) => session.accessToken(liveBinding(session), 'access-anna'),
    forbidden: (session) => session.end(liveBinding(session), 'forbidden'),
  };
  /** Anna's session has ended behind a save that never ends, so its deletion never ran. */
  async function endedBehindStalledSave(end = ends['sign-out'], failing: Partial<Vault> = {}) {
    const phone = phoneWith({ refresh: async () => ({ kind: 'rejected' }) }, failing);
    await phone.session.signIn('anna@example.test', 'x');
    failing.writeFile = never;
    phone.session.checked(liveBinding(phone.session), meOf(ANNA));
    await settled();
    await end?.(phone.session);
    await settled();
    expect(phone.session.state().status).toBe('signedOut');
    expect(phone.phone.file).not.toBeNull();
    return phone;
  }

  for (const [name, end] of Object.entries(ends))
    test(`an end by ${name} behind a save that never ends opens nobody at the next start, and that start deletes the session`, async () => {
      const { phone, vault } = await endedBehindStalledSave(end);
      expect((await startAgain(vault)).state()).toEqual(signedOut());
      expect(phone).toEqual({ key: null, file: null, mark: true });
      expect((await startAgain(vault)).state()).toEqual(signedOut());
    });

  test('the mark is there before anybody sees the signed-out page', async () => {
    const { session, phone } = phoneWith({});
    await session.signIn('anna@example.test', 'x');
    const seen: unknown[] = [];
    session.subscribe(() => session.state().status === 'signedOut' && seen.push(phone.mark));
    session.signOutHere();
    expect(seen).toEqual([true]);
    await settled();
    expect(phone).toEqual({ key: null, file: null, mark: true });
  });

  test('without a mark the signed-out page warns until the deletion worked', async () => {
    const failing: Partial<Vault> = { writeMark: broken };
    const { session, phone } = phoneWith({}, failing);
    await session.signIn('anna@example.test', 'x');
    session.signOutHere();
    expect(session.state()).toEqual({ status: 'signedOut', reason: null, wipeFailed: true });
    await settled();
    expect(session.state()).toEqual(signedOut());
    expect(phone).toEqual({ key: null, file: null });

    const stalled = await endedBehindStalledSave(ends['sign-out'], { writeMark: broken });
    expect(stalled.session.state()).toEqual({ status: 'signedOut', reason: null, wipeFailed: true });

    await session.signIn('anna@example.test', 'x');
    Object.assign(failing, { deleteKey: stuck, deleteFile: stuck });
    session.signOutHere();
    await settled();
    expect(session.state()).toEqual({ status: 'signedOut', reason: null, wipeFailed: true });
  });

  test('a phone that cannot say whether the mark is there opens nothing and deletes nothing', async () => {
    const { session, phone, vault } = phoneWith({});
    await session.signIn('anna@example.test', 'x');
    const before = { ...phone };
    expect((await startAgain(vault, { hasMark: broken })).state()).toEqual(signedOut());
    expect(phone).toEqual(before);
    expect((await startAgain(vault)).binding()?.userId).toBe(ANNA);
  });

  test('a sign-in after a marked end opens at the next start', async () => {
    const { phone, vault } = await endedBehindStalledSave();
    // The deletion fails too, so the mark is still there when Ben signs in.
    const ben = await startAgain(vault, { deleteKey: stuck, deleteFile: stuck });
    expect(phone.mark).toBe(true);
    expect(await ben.signIn('ben@example.test', 'x')).toBe('signed_in');
    expect(phone.mark).toBeUndefined();
    expect((await startAgain(vault)).binding()?.userId).toBe(BEN);
  });

  test('an app killed between the new save and the removal of the mark asks for a sign-in', async () => {
    const { vault, phone } = await endedBehindStalledSave();
    const ben = await startAgain(vault, { deleteKey: stuck, deleteFile: stuck, deleteMark: broken });
    expect(await ben.signIn('ben@example.test', 'x')).toBe('signed_in');
    expect(phone.mark).toBe(true);
    expect((await startAgain(vault)).state()).toEqual(signedOut());
    expect(phone).toEqual({ key: null, file: null, mark: true });
  });

  test('neither a sign-in nor a late save takes away the mark of a newer sign-out', async () => {
    const failing: Partial<Vault> = { deleteKey: stuck, deleteFile: stuck };
    const { session, phone, vault } = phoneWith({}, failing);
    const stop = session.subscribe(() => session.state().status === 'signedIn' && session.signOutHere());
    await session.signIn('anna@example.test', 'x');
    await settled();
    stop();
    expect(phone.mark).toBe(true);

    await session.signIn('anna@example.test', 'x');
    const held = Promise.withResolvers<void>();
    failing.writeFile = async (bytes) => {
      await held.promise;
      await vault.writeFile(bytes);
    };
    session.checked(liveBinding(session), meOf(ANNA));
    await settled();
    session.signOutHere();
    held.resolve();
    await settled();
    expect(phone.file).not.toBeNull();
    expect(phone.mark).toBe(true);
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
