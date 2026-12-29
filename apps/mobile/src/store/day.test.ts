import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { FIELD_SYNC_ME_PATH } from '@werkflow/contracts/me';
import { FIELD_SYNC_TODAY_PATH, fieldSyncTodaySchema } from '@werkflow/contracts/today';
import { createOutboxStore } from '../outbox/outbox-store';
import { createUnsentWork } from '../outbox/unsent-work';
import { createFieldSyncClient } from '../api/field-sync-client';
import {
  ANNA,
  BEN,
  memoryVault,
  meOf,
  ORGANIZATION,
  OTHER_ORGANIZATION,
  scriptedAuth,
  settled,
  tokensOf,
  THIS_APP,
} from '../session/fixtures';
import { createSession } from '../session/session';
import { createSessionStore } from '../session/session-store';
import { createDay } from './day';
import { clearingDay, createDayStore } from './day-store';
import { createDeviceStore } from './device-store';
import { DAMAGES, failureOf, keptOf, memoryDatabase, todayOf } from './fixtures';

const NOW = new Date('2026-12-23T08:00:00.000Z');
const MIDNIGHT = new Date('2026-12-23T23:00:00.000Z');
beforeEach(() => void jest.useFakeTimers({ now: NOW }));
afterEach(() => void jest.useRealTimers());
const anna = { userId: ANNA, organizationId: ORGANIZATION };
const rows = (phone: ReturnType<typeof memoryDatabase>['phone']) =>
  phone.file?.sqlite.query('SELECT user_id FROM day_snapshots').all();
/** From now on nothing leaves the file. */
const failDeletions = (phone: ReturnType<typeof memoryDatabase>['phone']): void => {
  phone.meddle = (sql) => {
    if (sql.startsWith('DELETE')) throw new Error('disk I/O error');
  };
};

describe('the stored day', () => {
  test('a refusal after a locked day read preserves the other visits and earlier refusals', async () => {
    const first = app();
    await first.signIn('anna');
    const kept = keptOf(ANNA);
    const other = 'c0000000-0000-4000-8000-000000000002';
    const earlier = 'c0000000-0000-4000-8000-000000000003';
    const assignments = kept.day.assignments.map((job) => ({ ...job, jobId: other }));
    await first.store.save(
      { ...kept, day: { ...kept.day, assignments: [...kept.day.assignments, ...assignments] } },
      [earlier],
    );
    const again = app(first.phone);
    file(again).meddle = (sql) => {
      if (sql.startsWith('SELECT snapshot')) throw new Error('database is locked');
    };
    await again.session.restore();
    await again.checked('offline');
    expect(again.day.state()).toMatchObject({ day: null, storage: 'failed' });
    file(again).meddle = () => undefined;
    const refused = 'c0000000-0000-4000-8000-000000000001';
    await again.day.refuseJob(refused);
    expect(await again.store.read(anna)).toEqual({ ...kept, day: { ...kept.day, assignments } });
    expect(await again.store.refusals(anna)).toEqual([earlier, refused]);
  });

  test('only its person reads it, and only in its organization; anybody else wipes it', async () => {
    for (const other of [{ userId: BEN }, { organizationId: OTHER_ORGANIZATION }]) {
      const { phone, parts } = memoryDatabase();
      const store = createDayStore(createDeviceStore(parts));
      await store.save(keptOf(ANNA));
      expect(await store.read(anna)).toEqual(keptOf(ANNA));
      expect(await store.read({ ...anna, ...other })).toBeNull();
      expect(rows(phone)).toEqual([]);
    }
  });

  test("the next person's day takes the place of the last one's", async () => {
    const { phone, parts } = memoryDatabase();
    const store = createDayStore(createDeviceStore(parts));
    await store.save(keptOf(ANNA));
    await store.save(keptOf(BEN));
    expect(rows(phone)).toEqual([{ user_id: BEN }]);
  });

  test('it is there until validUntil and gone from the file with it', async () => {
    const { phone, parts } = memoryDatabase();
    const store = createDayStore(createDeviceStore(parts));
    await store.save(keptOf(ANNA));
    jest.setSystemTime(MIDNIGHT.getTime() - 1);
    expect(await store.read(anna)).not.toBeNull();
    jest.setSystemTime(MIDNIGHT);
    expect(await store.read(anna)).toBeNull();
    expect(rows(phone)).toEqual([]);
  });

  test('a day in a shape this version does not know is none', async () => {
    const { phone, parts } = memoryDatabase();
    const store = createDayStore(createDeviceStore(parts));
    await store.save(keptOf(ANNA));
    phone.file?.sqlite.run(`UPDATE day_snapshots SET snapshot = '{"version":"1"}'`);
    expect(await store.read(anna)).toBeNull();
  });

  test('a store nobody can read holds no day to wipe, and a wipe that fails says so', async () => {
    const { phone, parts } = memoryDatabase();
    await createDayStore(createDeviceStore(parts)).save(keptOf(ANNA));
    const { key } = phone;
    phone.key = null;
    await createDayStore(createDeviceStore(parts)).wipe();
    phone.key = key;
    failDeletions(phone);
    expect(await failureOf(createDayStore(createDeviceStore(parts)).wipe())).toEqual(
      new Error('disk I/O error'),
    );
  });
});

/** `value` with a field more in each of its objects, as a later server may send it. */
function withMore(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withMore);
  if (typeof value !== 'object' || value === null) return value;
  const known = Object.entries(value).map(([name, part]) => [name, withMore(part)]);
  return { ...Object.fromEntries(known), later: 1 };
}

type Request = ReturnType<typeof createFieldSyncClient>['request'];
/** Why there is no answer, or what the server sent. */
type Reply = 'offline' | 'failed' | 'ended' | object;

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
  const device = createDeviceStore(phone.database.parts);
  const store = createDayStore(device);
  const session = createSession({ store: clearingDay(createSessionStore(phone.vault), store), auth });
  const request: Request = async (binding, _, schema) => {
    server.asked += 1;
    const reply = await server.reply(binding.userId);
    if (!session.isLive(binding)) return { kind: 'ended' };
    return typeof reply === 'string' ? { kind: reply } : { kind: 'ok', value: schema.parse(reply) };
  };
  const day = createDay({ session, request, store });
  /** What `checkAccess` does with the server's answer. */
  const checked = async (answer: 'confirmed' | 'offline' | 'failed' | 'outdated'): Promise<void> => {
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    session.checked(binding, answer === 'confirmed' ? meOf(binding.userId) : answer);
    await settled();
  };
  const signIn = async (name: string): Promise<void> => {
    await session.signIn(`${name}@example.test`, 'x');
    await checked('confirmed');
  };
  /** What `chooseOrganization` does once the server confirmed the other organization. */
  const choose = async (): Promise<void> => {
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    session.choose(binding, meOf(binding.userId, OTHER_ORGANIZATION));
    await settled();
  };
  return { phone, server, store, device, session, day, checked, choose, signIn };
}
const file = ({ phone }: ReturnType<typeof app>) => phone.database.phone;

describe('the day on „Heute“', () => {
  test('it comes from the server, and without signal from the phone, also after a restart', async () => {
    const first = app();
    await first.signIn('anna');
    expect(first.day.state()).toEqual({
      day: todayOf(ANNA),
      confirmedAt: NOW.toISOString(),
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

  test('its age is the last answer’s: without signal it stays, also after a restart, and an answer renews it', async () => {
    const first = app();
    await first.signIn('anna');
    jest.setSystemTime(NOW.getTime() + 60_000);
    const again = app(first.phone);
    await again.session.restore();
    await again.checked('offline');
    expect(again.day.state().confirmedAt).toBe('2026-12-23T08:00:00.000Z');
    await again.checked('confirmed');
    expect(again.day.state().confirmedAt).toBe('2026-12-23T08:01:00.000Z');
    // An app from before the age was kept has stored a day without one.
    file(first).file?.sqlite.run(
      "UPDATE day_snapshots SET snapshot = json_remove(snapshot, '$.confirmedAt')",
    );
    expect(await again.store.read(anna)).toEqual(keptOf(ANNA, null));
  });

  test('a pull to refresh ends with the answer, whatever it is, and at once when none is awaited', async () => {
    const running = app();
    await running.signIn('anna');
    await running.day.answered();
    const answer = Promise.withResolvers<Reply>();
    running.server.reply = () => answer.promise;
    await running.checked('confirmed');
    let ended = false;
    const refreshed = running.day.answered().then(() => (ended = true));
    await settled();
    expect(ended).toBe(false);
    answer.resolve('offline');
    await refreshed;
    expect(running.day.state()).toMatchObject({ day: todayOf(ANNA), noAnswer: 'offline' });
  });

  test('a pull to refresh also ends with the session, the organization and an app that is too old', async () => {
    const ends = {
      outdated: ({ checked }) => checked('outdated'),
      'sign-out': async ({ session }) => session.signOutHere(),
      organization: ({ choose }) => choose(),
    } satisfies Record<string, (running: ReturnType<typeof app>) => Promise<void>>;
    for (const [name, end] of Object.entries(ends)) {
      const running = app();
      await running.signIn('anna');
      running.server.reply = () => new Promise<Reply>(() => undefined);
      await running.checked('confirmed');
      const ended: string[] = [];
      void running.day.answered().then(() => ended.push(name));
      await settled();
      expect(ended).toEqual([]);
      await end(running);
      await settled();
      expect(ended).toEqual([name]);
      // The block hides the day. It is still there for the updated app, and nothing says „kein Netz“.
      if (name === 'outdated')
        expect(running.day.state()).toMatchObject({ day: todayOf(ANNA), noAnswer: null });
    }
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
    expect(await running.store.read(anna)).toEqual({ day: newer, confirmedAt: NOW.toISOString() });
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

  test('a field the server adds is dropped, and the day shows and stays', async () => {
    const day = todayOf(ANNA);
    const more = { ...day, assignments: withMore(day.assignments), later: 1 };
    // The contract the server builds the day with refuses the same fields.
    expect(fieldSyncTodaySchema.safeParse(more).success).toBe(false);
    const running = app();
    running.server.reply = () => more;
    await running.signIn('anna');
    expect(running.day.state()).toMatchObject({ day: todayOf(ANNA), noAnswer: null, storage: 'ok' });
    expect(await running.store.read(anna)).toEqual(keptOf(ANNA, NOW.toISOString()));
  });

  test('it leaves the screen the moment it ends, and the app asks for the new one', async () => {
    const running = app();
    await running.signIn('anna');
    running.server.reply = () => 'offline';
    jest.setSystemTime(MIDNIGHT);
    jest.advanceTimersByTime(MIDNIGHT.getTime() - NOW.getTime());
    // The screen shows that the new day loads, not that there is nothing.
    expect(running.day.state()).toMatchObject({ day: null, confirmedAt: null, loading: true });
    await settled();
    expect(running.day.state()).toMatchObject({ loading: false, noAnswer: 'offline' });
    expect(running.server.asked).toBe(2);
    expect(rows(file(running))).toEqual([]);
  });

  test('a day that ends while the app is open says that the new one loads, never nothing', async () => {
    const running = app();
    await running.signIn('anna');
    const answer = Promise.withResolvers<Reply>();
    running.server.reply = () => answer.promise;
    jest.setSystemTime(MIDNIGHT);
    jest.advanceTimersByTime(MIDNIGHT.getTime() - NOW.getTime());
    await settled();
    expect(running.day.state()).toMatchObject({ day: null, loading: true, noAnswer: null });
    answer.resolve('offline');
    await settled();
    expect(running.day.state()).toMatchObject({ day: null, loading: false, noAnswer: 'offline' });
  });

  test('the return to the app drops a day that ended while the phone slept, before any answer', async () => {
    const running = app();
    await running.signIn('anna');
    running.session.setForeground(false);
    // Android's timers stood still, so none of them fires.
    jest.setSystemTime(MIDNIGHT.getTime() + 8 * 3_600_000);
    running.session.setForeground(true);
    expect(running.day.state()).toMatchObject({ day: null, loading: true });
    expect(running.server.asked).toBe(1);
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

  test('a stalled day wipe reports failure and a retry can finish the sign-out', async () => {
    const running = app();
    await running.signIn('anna');
    const { wipe } = running.store;
    running.store.wipe = () => new Promise<never>(() => undefined);
    running.session.signOutHere();
    await settled();
    jest.advanceTimersByTime(3000);
    await settled();
    expect(running.session.state()).toMatchObject({ status: 'signedOut', wipeFailed: true });
    running.store.wipe = wipe;
    await running.session.wipe();
    expect(running.session.state()).toMatchObject({ wipeFailed: false });
    expect(rows(file(running))).toEqual([]);
  });

  test('damage confined to time_events offers a fresh store on Heute even after a successful day load', async () => {
    const running = app();
    await running.signIn('anna');
    const disk = file(running);
    const original = disk.file;
    disk.meddle = (sql) => {
      if (disk.file === original && /time_events|quick_check/.test(sql)) throw new Error(DAMAGES[0]);
    };
    const outbox = createOutboxStore(running.device);
    expect(await failureOf(outbox.count(anna))).toMatchObject({ reason: 'unreadable' });
    expect(running.day.state().storage).toBe('unreadable');
    await running.day.reload();
    expect(running.day.state()).toMatchObject({ day: todayOf(ANNA), storage: 'unreadable' });
    expect(disk.file).toBe(original);
    await running.day.startNewStore();
    expect(disk.file).not.toBe(original);
    expect(running.day.state().storage).toBe('ok');
    expect(await createUnsentWork(running.device, outbox).held()).toEqual([]);
  });

  test('a wipe that fails shows as a failed sign-out, and the return to the app repeats it', async () => {
    const running = app();
    await running.signIn('anna');
    failDeletions(file(running));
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

  test('a wipe that the closed app never finished is made up for at the next start, and shows if it fails', async () => {
    const running = app();
    await running.signIn('anna');
    // The session is gone from the phone, and the app is closed before the day was.
    await createSessionStore(running.phone.vault).clear();
    failDeletions(file(running));
    const again = app(running.phone);
    await again.session.restore();
    expect(again.session.state()).toMatchObject({ status: 'signedOut', wipeFailed: true });
    file(again).meddle = () => undefined;
    const third = app(running.phone);
    await third.session.restore();
    expect(third.session.state()).toMatchObject({ status: 'signedOut', wipeFailed: false });
    expect(rows(file(third))).toEqual([]);
  });

  test('a key store that does not answer at the start deletes nothing', async () => {
    const running = app();
    await running.signIn('anna');
    const { vault, database } = running.phone;
    const again = app({ database, vault: { ...vault, readKey: () => Promise.reject(new Error('locked')) } });
    await again.session.restore();
    expect(again.session.state()).toMatchObject({ status: 'signedOut', wipeFailed: false });
    expect(rows(file(again))).toHaveLength(1);
  });

  test('a sign-in without signal wipes the day an earlier session left, and says if it cannot', async () => {
    const running = app();
    await running.signIn('anna');
    failDeletions(file(running));
    running.session.signOutHere();
    await settled();
    await running.session.signIn('ben@example.test', 'x');
    await running.checked('offline');
    expect(running.day.state()).toMatchObject({ day: null, noAnswer: 'offline', storage: 'failed' });
    file(running).meddle = () => undefined;
    await running.checked('offline');
    expect(running.day.state()).toMatchObject({ storage: 'ok' });
    expect(rows(file(running))).toEqual([]);
  });

  test('a change of organization leaves nothing of the old one, neither on the screen nor in the file', async () => {
    const running = app();
    await running.signIn('anna');
    running.server.reply = () => 'offline';
    await running.choose();
    expect(running.day.state()).toMatchObject({ day: null, noAnswer: 'offline' });
    expect(rows(file(running))).toEqual([]);
  });

  test('a wipe that fails at the change is repeated by whatever loads next, also after a restart', async () => {
    const other = todayOf(ANNA, OTHER_ORGANIZATION);
    const failed = async () => {
      const running = app();
      await running.signIn('anna');
      failDeletions(file(running));
      running.server.reply = () => other;
      await running.choose();
      expect(running.day.state()).toMatchObject({ day: other, storage: 'failed' });
      expect(rows(file(running))).toHaveLength(1);
      file(running).meddle = () => undefined;
      return running;
    };
    const stayed = await failed();
    await stayed.checked('offline');
    expect(stayed.day.state()).toMatchObject({ day: other, storage: 'ok' });
    const again = app((await failed()).phone);
    await again.session.restore();
    await settled();
    expect(again.day.state().day).toBeNull();
    expect(rows(file(again))).toEqual([]);
  });

  test("the next person never sees the last one's day", async () => {
    const running = app();
    await running.signIn('anna');
    running.session.signOutHere();
    running.server.reply = () => 'offline';
    await running.signIn('ben');
    expect(running.day.state()).toMatchObject({ day: null, noAnswer: 'offline' });
  });

  test("an unreadable store says so beside the server's day, and a tap starts a new one that keeps it, also without signal", async () => {
    const first = app();
    await first.signIn('anna');
    file(first).key = null;
    const again = app(first.phone);
    await again.session.restore();
    await again.checked('confirmed');
    expect(again.day.state()).toMatchObject({ day: todayOf(ANNA), storage: 'unreadable' });
    again.server.reply = () => 'offline';
    await again.day.startNewStore();
    expect(again.day.state()).toMatchObject({ day: todayOf(ANNA), storage: 'ok', noAnswer: 'offline' });
    expect(await again.store.read(anna)).toEqual(keptOf(ANNA, NOW.toISOString()));
  });

  test('a save that fails after the next load has begun still says so', async () => {
    const running = app();
    const saving = Promise.withResolvers<void>();
    const { save } = running.store;
    running.store.save = () => saving.promise;
    await running.signIn('anna');
    running.server.reply = () => new Promise<Reply>(() => undefined);
    await running.checked('confirmed');
    saving.reject(new Error('disk full'));
    await settled();
    expect(running.day.state()).toMatchObject({ day: todayOf(ANNA), storage: 'failed' });
    running.store.save = save;
    await running.checked('offline');
    expect(running.day.state().storage).toBe('ok');
  });

  test('a store that fails for now is not called unreadable', async () => {
    const running = app();
    running.phone.database.parts.readKey = () => Promise.reject(new Error('locked'));
    await running.signIn('anna');
    expect(running.day.state()).toMatchObject({ day: todayOf(ANNA), storage: 'failed' });
  });
});

test('a start asks the server once who the person is and once for their day', async () => {
  const database = memoryDatabase();
  const { vault } = memoryVault();
  const { auth } = scriptedAuth({
    signIn: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'anna') }),
  });
  const start = () => {
    const asked: string[] = [];
    const send: typeof fetch = Object.assign(
      async (address: RequestInfo | URL) => {
        const { pathname } = new URL(String(address));
        asked.push(pathname);
        return Response.json(pathname === FIELD_SYNC_ME_PATH ? meOf(ANNA) : todayOf(ANNA));
      },
      { preconnect: () => undefined },
    );
    const store = createDayStore(createDeviceStore(database.parts));
    const session = createSession({ store: clearingDay(createSessionStore(vault), store), auth });
    const client = createFieldSyncClient({
      session,
      app: THIS_APP,
      backendUrl: 'https://server.example.test',
      send,
    });
    const day = createDay({ session, request: client.request, store });
    return { asked, session, client, day };
  };
  for (const open of ['signIn', 'restore'] as const) {
    const { asked, session, client, day } = start();
    await (open === 'signIn' ? session.signIn('anna@example.test', 'x') : session.restore());
    await client.checkAccess();
    for (let turn = 0; turn < 5; turn += 1) await settled();
    expect(day.state(), open).toMatchObject({ day: todayOf(ANNA), loading: false, storage: 'ok' });
    expect(asked, open).toEqual([FIELD_SYNC_ME_PATH, FIELD_SYNC_TODAY_PATH]);
  }
});
