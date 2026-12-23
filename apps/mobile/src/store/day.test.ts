import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import type { FieldSyncToday } from '@werkflow/contracts/today';
import type { createFieldSyncClient } from '../api/field-sync-client';
import {
  ANNA,
  BEN,
  memoryVault,
  ORGANIZATION,
  OTHER_ORGANIZATION,
  scriptedAuth,
  settled,
  todayOf,
  tokensOf,
} from '../session/fixtures';
import { createSession } from '../session/session';
import { createSessionStore } from '../session/session-store';
import { createDay } from './day';
import { clearingDay, createDayStore } from './day-store';
import { createDeviceStore } from './device-store';
import { failureOf, memoryDatabase } from './fixtures';

const NOW = new Date('2026-12-23T08:00:00.000Z');
const MIDNIGHT = new Date('2026-12-23T23:00:00.000Z');
beforeEach(() => void jest.useFakeTimers({ now: NOW }));
afterEach(() => void jest.useRealTimers());
const anna = { userId: ANNA, organizationId: ORGANIZATION };
const rows = (phone: ReturnType<typeof memoryDatabase>['phone']) =>
  phone.file?.sqlite.query('SELECT user_id FROM day_snapshots').all();

describe('the stored day', () => {
  test('only its person reads it, and only in its organization', async () => {
    const store = createDayStore(createDeviceStore(memoryDatabase().parts));
    await store.save(todayOf(ANNA));
    expect(await store.read(anna)).toEqual(todayOf(ANNA));
    expect(await store.read({ ...anna, userId: BEN })).toBeNull();
    expect(await store.read({ ...anna, organizationId: OTHER_ORGANIZATION })).toBeNull();
  });

  test("the next person's day takes the place of the last one's", async () => {
    const { phone, parts } = memoryDatabase();
    const store = createDayStore(createDeviceStore(parts));
    await store.save(todayOf(ANNA));
    await store.save(todayOf(BEN));
    expect(rows(phone)).toEqual([{ user_id: BEN }]);
  });

  test('it is there until validUntil and gone from the file with it, whoever asks', async () => {
    const { phone, parts } = memoryDatabase();
    const store = createDayStore(createDeviceStore(parts));
    await store.save(todayOf(ANNA));
    jest.setSystemTime(MIDNIGHT.getTime() - 1);
    expect(await store.read(anna)).not.toBeNull();
    jest.setSystemTime(MIDNIGHT);
    expect(await store.read({ ...anna, userId: BEN })).toBeNull();
    expect(rows(phone)).toEqual([]);
  });

  test('a day in a shape this version does not know is none', async () => {
    const { phone, parts } = memoryDatabase();
    const store = createDayStore(createDeviceStore(parts));
    await store.save(todayOf(ANNA));
    phone.file?.sqlite.run(`UPDATE day_snapshots SET snapshot = '{"version":"1"}'`);
    expect(await store.read(anna)).toBeNull();
  });

  test('a store nobody can read holds no day to wipe, and a wipe that fails says so', async () => {
    const { phone, parts } = memoryDatabase();
    await createDayStore(createDeviceStore(parts)).save(todayOf(ANNA));
    const { key } = phone;
    phone.key = null;
    await createDayStore(createDeviceStore(parts)).wipe();
    phone.key = key;
    phone.meddle = (sql) => {
      if (sql.startsWith('DELETE')) throw new Error('disk I/O error');
    };
    expect(await failureOf(createDayStore(createDeviceStore(parts)).wipe())).toEqual(
      new Error('disk I/O error'),
    );
  });
});

type Request = ReturnType<typeof createFieldSyncClient>['request'];
type Reply = FieldSyncToday | 'offline' | 'failed' | 'ended';

/** The app on `phone`, whose server answers the day with `reply`. `started` again is a restart. */
function app(phone = { database: memoryDatabase(), vault: memoryVault().vault }) {
  const server: { reply: (userId: string) => Reply | Promise<Reply>; asked: number } = {
    reply: (userId) => todayOf(userId),
    asked: 0,
  };
  const { auth } = scriptedAuth({
    signIn: async (email) => ({
      kind: 'session',
      tokens: tokensOf(email.startsWith('ben') ? BEN : ANNA, 'token'),
    }),
  });
  const store = createDayStore(createDeviceStore(phone.database.parts));
  const session = createSession({ store: clearingDay(createSessionStore(phone.vault), store), auth });
  const request: Request = async (binding, _, schema) => {
    server.asked += 1;
    const reply = await server.reply(binding.userId);
    if (!session.isLive(binding)) return { kind: 'ended' };
    return typeof reply === 'string' ? { kind: reply } : { kind: 'ok', value: schema.parse(reply) };
  };
  const day = createDay({ session, request, store });
  /** What `checkAccess` does with the server's answer. */
  const checked = async (answer: 'confirmed' | 'offline' | 'failed'): Promise<void> => {
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    session.checked(binding, answer === 'confirmed' ? { organizationId: ORGANIZATION } : answer);
    await settled();
  };
  const signIn = async (name: string): Promise<void> => {
    await session.signIn(`${name}@example.test`, 'x');
    await checked('confirmed');
  };
  return { phone, server, store, session, day, checked, signIn };
}
const file = ({ phone }: ReturnType<typeof app>) => phone.database.phone;

describe('the day on „Heute“', () => {
  test('it comes from the server, and without signal from the phone, also after a restart', async () => {
    const first = app();
    await first.signIn('anna');
    expect(first.day.state()).toEqual({
      day: todayOf(ANNA),
      loading: false,
      noAnswer: null,
      storage: 'ok',
    });
    const again = app(first.phone);
    await again.session.restore();
    await settled();
    // The stored day shows before any answer.
    expect(again.day.state().day).toEqual(todayOf(ANNA));
    await again.checked('offline');
    expect(again.day.state()).toMatchObject({ day: todayOf(ANNA), loading: false, noAnswer: 'offline' });
    expect(again.server.asked).toBe(0);
  });

  test('a failed answer keeps the shown day, and the next one replaces it', async () => {
    const running = app();
    await running.signIn('anna');
    running.server.reply = () => 'offline';
    await running.checked('confirmed');
    expect(running.day.state()).toMatchObject({ day: todayOf(ANNA), noAnswer: 'offline' });
    const newer = { ...todayOf(ANNA), version: '2' };
    running.server.reply = () => newer;
    await running.day.reload();
    expect(running.day.state()).toMatchObject({ day: newer, noAnswer: null });
    expect(await running.store.read(anna)).toEqual(newer);
  });

  test('once the server answers again, „kein Netz“ is gone before the day arrives', async () => {
    const running = app();
    await running.signIn('anna');
    await running.checked('offline');
    running.server.reply = () => new Promise<Reply>(() => undefined);
    await running.checked('confirmed');
    expect(running.day.state()).toMatchObject({ day: todayOf(ANNA), loading: true, noAnswer: null });
  });

  test("another person's or organization's day is neither shown nor stored", async () => {
    for (const foreign of [todayOf(BEN), todayOf(ANNA, OTHER_ORGANIZATION)]) {
      const running = app();
      running.server.reply = () => foreign;
      await running.signIn('anna');
      expect(running.day.state()).toMatchObject({ day: null, noAnswer: 'failed' });
      expect(rows(file(running))).toEqual([]);
    }
  });

  test('it leaves the screen the moment it ends, and the app asks for the new one', async () => {
    const running = app();
    await running.signIn('anna');
    running.server.reply = () => 'offline';
    jest.setSystemTime(MIDNIGHT);
    jest.advanceTimersByTime(MIDNIGHT.getTime() - NOW.getTime());
    expect(running.day.state().day).toBeNull();
    await settled();
    expect(running.server.asked).toBe(2);
    expect(rows(file(running))).toEqual([]);
  });

  test('a day that has ended by the clock of the phone is a failed answer, not a blank screen', async () => {
    const running = app();
    jest.setSystemTime(MIDNIGHT);
    await running.signIn('anna');
    expect(running.day.state()).toMatchObject({ day: null, loading: false, noAnswer: 'failed' });
    expect(rows(file(running))).toEqual([]);
  });

  test('a return after the day ended shows it no more, even without signal', async () => {
    const running = app();
    await running.signIn('anna');
    jest.setSystemTime(MIDNIGHT);
    await running.checked('offline');
    expect(running.day.state()).toMatchObject({ day: null, noAnswer: 'offline' });
  });

  test('a sign-out and a refused person leave no day, neither on the screen nor in the file', async () => {
    for (const end of ['sign-out', 'forbidden'] as const) {
      const running = app();
      await running.signIn('anna');
      expect(rows(file(running))).toEqual([{ user_id: ANNA }]);
      const binding = running.session.binding();
      if (end === 'sign-out' || !binding) running.session.signOutHere();
      else running.session.end(binding, 'forbidden');
      expect(running.day.state().day).toBeNull();
      await settled();
      expect(rows(file(running)), end).toEqual([]);
    }
  });

  test('a sign-out at any moment of the answer and its storing leaves no day', async () => {
    for (let steps = 0; steps < 60; steps += 1) {
      const running = app();
      await running.signIn('anna');
      const answer = Promise.withResolvers<Reply>();
      running.server.reply = () => answer.promise;
      await running.checked('confirmed');
      answer.resolve({ ...todayOf(ANNA), version: '2' });
      for (let step = 0; step < steps; step += 1) await Promise.resolve();
      running.session.signOutHere();
      await settled();
      expect(running.day.state().day, `after ${steps} steps`).toBeNull();
      expect(rows(file(running)), `after ${steps} steps`).toEqual([]);
    }
  });

  test('a wipe that fails shows as a failed sign-out, and the return to the app repeats it', async () => {
    const running = app();
    await running.signIn('anna');
    file(running).meddle = (sql) => {
      if (sql.startsWith('DELETE')) throw new Error('disk I/O error');
    };
    running.session.signOutHere();
    await settled();
    expect(running.session.state()).toMatchObject({ status: 'signedOut', wipeFailed: true });
    file(running).meddle = () => undefined;
    running.session.setForeground(false);
    running.session.setForeground(true);
    await settled();
    expect(running.session.state()).toMatchObject({ wipeFailed: false });
    expect(rows(file(running))).toEqual([]);
  });

  test("the next person never sees the last one's day", async () => {
    const running = app();
    await running.signIn('anna');
    running.session.signOutHere();
    running.server.reply = () => 'offline';
    await running.signIn('ben');
    expect(running.day.state()).toMatchObject({ day: null, noAnswer: 'offline' });
  });

  test("an unreadable store says so beside the server's day, and a tap starts a new one that keeps it", async () => {
    const first = app();
    await first.signIn('anna');
    file(first).key = null;
    const again = app(first.phone);
    await again.session.restore();
    await again.checked('confirmed');
    expect(again.day.state()).toMatchObject({ day: todayOf(ANNA), storage: 'unreadable' });
    await again.day.startNewStore();
    expect(again.day.state()).toMatchObject({ day: todayOf(ANNA), storage: 'ok' });
    expect(await again.store.read(anna)).toEqual(todayOf(ANNA));
  });

  test('a store that fails for now is not called unreadable', async () => {
    const running = app();
    running.phone.database.parts.readKey = () => Promise.reject(new Error('locked'));
    await running.signIn('anna');
    expect(running.day.state()).toMatchObject({ day: todayOf(ANNA), storage: 'failed' });
  });
});
