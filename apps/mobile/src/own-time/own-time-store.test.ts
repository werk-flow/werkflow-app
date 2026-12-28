import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test';
import type { createFieldSyncClient } from '../api/field-sync-client';
import {
  ANNA,
  BEN,
  memoryVault,
  meOf,
  OTHER_ORGANIZATION,
  scriptedAuth,
  settled,
  tokensOf,
} from '../session/fixtures';
import { createSession } from '../session/session';
import { createSessionStore } from '../session/session-store';
import { entryOf, ownTimeAnswer } from './fixtures';
import { correctionTarget, reviewOf } from './own-time';
import { createOwnTime } from './own-time-store';

beforeEach(() => void setSystemTime(new Date(ownTimeAnswer().confirmedAt)));
afterEach(() => void setSystemTime());

type Request = ReturnType<typeof createFieldSyncClient>['request'];
type Reply = 'offline' | 'failed' | object;

/** The app of Anna or Ben, whose server answers own time with `reply`. */
function app() {
  const server: {
    reply: (userId: string, path: string) => Reply | Promise<Reply>;
    asked: number;
    access: 'confirmed' | 'offline';
  } = { reply: (userId) => ownTimeAnswer({ userId }), asked: 0, access: 'confirmed' };
  const { auth } = scriptedAuth({
    signIn: async (email) => ({
      kind: 'session',
      tokens: tokensOf(email.startsWith('ben') ? BEN : ANNA, 'token'),
    }),
  });
  const session = createSession({ store: createSessionStore(memoryVault().vault), auth });
  const request: Request = async (binding, { path }, schema) => {
    server.asked += 1;
    const reply = await server.reply(binding.userId, path);
    if (!session.isLive(binding)) return { kind: 'ended' };
    return typeof reply === 'string' ? { kind: reply } : { kind: 'ok', value: schema.parse(reply) };
  };
  /** Checks the person's access as the app does; the server then says `server.access`. */
  const checkAccess = async (): Promise<void> => {
    const binding = bindingOf();
    session.checked(binding, server.access === 'confirmed' ? meOf(binding.userId) : server.access);
  };
  const ownTime = createOwnTime({ session, client: { request, checkAccess } });
  const bindingOf = () => {
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    return binding;
  };
  const checked = async (answer: 'confirmed' | 'offline' | 'failed' | 'outdated'): Promise<void> => {
    const binding = bindingOf();
    session.checked(binding, answer === 'confirmed' ? meOf(binding.userId) : answer);
    await settled();
  };
  const signIn = async (name: string): Promise<void> => {
    await session.signIn(`${name}@example.test`, 'x');
    await checked('confirmed');
  };
  return { server, session, ownTime, bindingOf, checked, signIn };
}

test('it is asked for only while a screen shows it, and a second visit shows the last one meanwhile', async () => {
  const { server, ownTime, checked, signIn } = app();
  await signIn('anna');
  expect(server.asked).toBe(0);
  const leave = ownTime.show();
  expect(ownTime.state()).toEqual({ time: null, noAnswer: null, filed: [] });
  await settled();
  expect(ownTime.state().time?.days).toHaveLength(2);
  await checked('confirmed');
  expect(server.asked).toBe(2);
  leave();
  await checked('confirmed');
  expect(server.asked).toBe(2);
  ownTime.show();
  expect(ownTime.state().time?.days).toHaveLength(2);
  await settled();
  expect(server.asked).toBe(3);
});

test('without an answer it says why, keeps what it showed, and the next answer ends that', async () => {
  const { server, ownTime, checked, signIn } = app();
  await signIn('anna');
  const shown = () => [ownTime.state().time?.days.length, ownTime.state().noAnswer];
  await checked('offline');
  ownTime.show();
  expect([...shown(), server.asked]).toEqual([undefined, 'offline', 0]);
  const answer = Promise.withResolvers<Reply>();
  server.reply = () => answer.promise;
  await checked('confirmed');
  // „Kein Netz“ is gone before own time arrives.
  expect(shown()).toEqual([undefined, null]);
  answer.resolve(ownTimeAnswer());
  await settled();
  expect(shown()).toEqual([2, null]);
  server.reply = () => 'failed';
  await ownTime.reload();
  expect(shown()).toEqual([2, 'failed']);
  server.reply = () => ownTimeAnswer({ entries: [] });
  await ownTime.reload();
  expect(shown()).toEqual([0, null]);
});

test('when the phone has already crossed Berlin midnight, history still includes the server’s first day', async () => {
  setSystemTime(new Date('2026-12-23T23:30:00Z'));
  const { server, ownTime, signIn } = app();
  await signIn('anna');
  server.reply = (_, path) => {
    const params = new URL(path, 'https://phone.example.test').searchParams;
    const from = params.get('from') ?? '';
    const to = params.get('to') ?? '';
    const entries = from <= '2026-11-23' ? [entryOf('first', 'clock_in', '2026-11-23T07:00:00Z')] : [];
    return ownTimeAnswer({ from, to, entries, confirmedAt: '2026-12-23T22:30:00Z' });
  };
  await ownTime.reload();
  const { time } = ownTime.state();
  expect(time?.days.map(({ date }) => date)).toEqual(['2026-11-23']);
  expect([time?.from, time?.to, server.asked]).toEqual(['2026-11-23', '2027-01-06', 2]);
});

test('a pull asks once for the person and once for own time, and ends with the answer', async () => {
  const { server, ownTime, signIn } = app();
  await signIn('anna');
  ownTime.show();
  await settled();
  const answer = Promise.withResolvers<Reply>();
  server.reply = () => answer.promise;
  let isOver = false;
  const pull = ownTime.refresh().then(() => (isOver = true));
  await settled();
  expect([server.asked, isOver]).toEqual([2, false]);
  answer.resolve(ownTimeAnswer({ entries: [] }));
  await pull;
  expect(ownTime.state().time?.days).toEqual([]);
  server.access = 'offline';
  await ownTime.refresh();
  expect([server.asked, ownTime.state().noAnswer]).toEqual([2, 'offline']);
});

test('an older answer never replaces a newer one', async () => {
  const { server, ownTime, signIn } = app();
  const older = Promise.withResolvers<Reply>();
  await signIn('anna');
  server.reply = () => older.promise;
  ownTime.show();
  server.reply = () => ownTimeAnswer({ entries: [] });
  await ownTime.reload();
  older.resolve(ownTimeAnswer());
  await settled();
  expect(ownTime.state().time?.days).toEqual([]);
});

test('a sign-out, another person and another organization leave nothing of it, also of an answer on its way', async () => {
  for (const change of ['sign-out', 'ben', 'organization'] as const) {
    const { server, session, ownTime, bindingOf, signIn } = app();
    await signIn('anna');
    ownTime.show();
    await settled();
    const late = Promise.withResolvers<Reply>();
    server.reply = () => late.promise;
    void ownTime.reload();
    server.reply = () => 'offline';
    if (change === 'organization') session.choose(bindingOf(), meOf(ANNA, OTHER_ORGANIZATION));
    else session.signOutHere();
    expect(ownTime.state().time, change).toBeNull();
    if (change === 'ben') await signIn('ben');
    late.resolve(ownTimeAnswer());
    await settled();
    expect(ownTime.state().time, change).toBeNull();
  }
});

test('a new name of the same person keeps what it showed when own time does not answer', async () => {
  const { server, session, ownTime, bindingOf, signIn } = app();
  await signIn('anna');
  ownTime.show();
  await settled();
  server.reply = () => 'offline';
  session.checked(bindingOf(), { ...meOf(ANNA), name: 'Anna Neu' });
  await settled();
  expect([ownTime.state().time?.days.length, ownTime.state().noAnswer]).toEqual([2, 'offline']);
});

test('an app that is too old asks for nothing, keeps what it showed and says neither „kein Netz“ nor a failure', async () => {
  const { server, session, ownTime, bindingOf, checked, signIn } = app();
  await signIn('anna');
  const shown = () => [ownTime.state().time?.days.length, ownTime.state().noAnswer];
  // The server's refusal of this very read is what tells the app.
  ownTime.show();
  await settled();
  server.reply = () => {
    session.checked(bindingOf(), 'outdated');
    return 'failed';
  };
  await ownTime.reload();
  expect([server.asked, ...shown()]).toEqual([2, 2, null]);
  await ownTime.reload();
  ownTime.show();
  await checked('outdated');
  expect([server.asked, ...shown()]).toEqual([2, 2, null]);
  // The first confirmed check after the block asks again.
  server.reply = () => ownTimeAnswer({ entries: [] });
  await checked('confirmed');
  expect([server.asked, ...shown()]).toEqual([3, 0, null]);
});

const OPERATION = 'e0000000-0000-4000-8000-000000000001';
const CORRECTION = { factId: 'first', timestamp: '2026-12-22T10:00:00.000Z', reason: 'Früher los.' };
const verdict = (outcome: string, code: string, operationId = OPERATION) => ({
  results: [{ operationId, outcome, code }],
});

test('a filed correction shows at once, and an answer asked for before it does not hide it', async () => {
  const { server, ownTime, signIn } = app();
  await signIn('anna');
  ownTime.show();
  await settled();
  const entry = ownTime.state().time?.days[1]?.intervals[0]?.end;
  if (!entry?.correctionSource) throw new Error('No correction source.');
  server.reply = () => verdict('conflict', 'version_conflict');
  expect(await ownTime.correct(OPERATION, entry, CORRECTION)).toBe('changed');
  expect(ownTime.state().filed).toEqual([]);
  const before = Promise.withResolvers<Reply>();
  server.reply = () => before.promise;
  void ownTime.reload();
  server.reply = () => verdict('accepted', 'accepted');
  expect(await ownTime.correct(OPERATION, entry, CORRECTION)).toBe('filed');
  before.resolve(ownTimeAnswer());
  await settled();
  expect(ownTime.state().filed).toEqual([entry.correctionSource]);
  server.reply = () => ownTimeAnswer();
  await ownTime.reload();
  expect(ownTime.state().filed).toEqual([]);
});

test('two requests stay in review together when history could not refresh between them', async () => {
  const { server, ownTime, signIn } = app();
  await signIn('anna');
  await ownTime.reload();
  const { time } = ownTime.state();
  const first = time?.days[1]?.intervals[0];
  const second = time?.days[0]?.intervals[0];
  if (!time || !first?.end || !second?.start) throw new Error('Missing activity.');
  server.reply = () => verdict('accepted', 'accepted');
  expect(await ownTime.correct(OPERATION, first.end, CORRECTION)).toBe('filed');
  server.reply = () => 'offline';
  await ownTime.reload();
  const next = 'e0000000-0000-4000-8000-000000000002';
  server.reply = () => verdict('accepted', 'accepted', next);
  expect(
    await ownTime.correct(next, second.start, {
      ...CORRECTION,
      factId: 'second',
      timestamp: '2026-12-23T06:30:00Z',
    }),
  ).toBe('filed');
  const reviews = () => [first, second].map((activity) => reviewOf(activity, ownTime.state().filed));
  expect(reviews()).toEqual(['in_review', 'in_review']);
  expect(correctionTarget(time, first.id, 'end', ownTime.state().filed)).toBeNull();
  server.reply = () => ownTimeAnswer();
  await ownTime.reload();
  expect(reviews()).toEqual([null, null]);
});

test('an answer to a correction means nothing to the next person', async () => {
  const { server, session, ownTime, signIn } = app();
  await signIn('anna');
  ownTime.show();
  await settled();
  const entry = ownTime.state().time?.days[1]?.intervals[0]?.end;
  if (!entry) throw new Error('No entry.');
  const late = Promise.withResolvers<Reply>();
  server.reply = () => late.promise;
  const sent = ownTime.correct(OPERATION, entry, CORRECTION);
  server.reply = () => 'offline';
  session.signOutHere();
  late.resolve(verdict('accepted', 'accepted'));
  expect(await sent).toBe('ended');
  expect(await ownTime.correct(OPERATION, entry, CORRECTION)).toBe('ended');
  expect(ownTime.state().filed).toEqual([]);
});

test('a late organization choice retires an open correction even after the next history arrives', async () => {
  const { server, session, ownTime, bindingOf, signIn } = app();
  await signIn('anna');
  await ownTime.reload();
  const original = bindingOf();
  const choice = Promise.withResolvers<void>();
  const chosen = choice.promise.then(() => session.choose(original, meOf(ANNA, OTHER_ORGANIZATION)));
  const entry = ownTime.state().time?.days[1]?.intervals[0]?.end;
  if (!entry) throw new Error('Missing correction.');
  expect(ownTime.isCurrent(entry)).toBe(true);
  choice.resolve();
  expect(await chosen).toBe(true);
  expect(ownTime.isCurrent(entry)).toBe(false);
  server.reply = () => ownTimeAnswer({ organizationId: OTHER_ORGANIZATION });
  await ownTime.reload();
  expect(ownTime.state().time).not.toBeNull();
  expect(ownTime.isCurrent(entry)).toBe(false);
  const reads = server.asked;
  server.reply = () => verdict('accepted', 'accepted');
  expect(await ownTime.correct(OPERATION, entry, CORRECTION)).toBe('ended');
  expect(server.asked).toBe(reads);
});

test('a refused source stays unavailable during a delayed or failed reload, until a fresh read', async () => {
  const { server, ownTime, signIn } = app();
  await signIn('anna');
  await ownTime.reload();
  const activity = ownTime.state().time?.days[1]?.intervals[0];
  if (!activity?.end) throw new Error('Missing activity.');
  const reopen = () => {
    const { time } = ownTime.state();
    return time && correctionTarget(time, activity.id, 'end');
  };
  const old = Promise.withResolvers<Reply>();
  server.reply = () => old.promise;
  const previous = ownTime.reload();
  server.reply = () => verdict('conflict', 'version_conflict');
  expect(await ownTime.correct(OPERATION, activity.end, CORRECTION)).toBe('changed');
  old.resolve(ownTimeAnswer());
  await previous;
  const delayed = Promise.withResolvers<Reply>();
  server.reply = () => delayed.promise;
  const read = ownTime.reload();
  expect(reopen()).toBeNull();
  delayed.resolve('offline');
  await read;
  expect(ownTime.state().noAnswer).toBe('offline');
  expect(ownTime.state().time?.days).toHaveLength(2);
  expect(reopen()).toBeNull();
  server.reply = () => ownTimeAnswer();
  await ownTime.reload();
  expect(reopen()?.entry.id).toBe('b');
});
