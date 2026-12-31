import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import type { FieldSyncToday } from '@werkflow/contracts/today';
import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { CLOCKED_OUT, WORKING } from '@werkflow/domain/fixtures/clock-state';
import { NOTHING_SHOWN } from '@werkflow/domain/shown-clock-rule';
import type { createFieldSyncClient } from '../api/field-sync-client';
import { app as appWithClock, clockOf, newPhone, quiet } from '../outbox/fixtures';
import {
  ANNA,
  BEN,
  meOf,
  ORGANIZATION,
  OTHER_ORGANIZATION,
  scriptedAuth,
  settled,
  tokensOf,
} from '../session/fixtures';
import { createSession, type AppSession } from '../session/session';
import { createSessionStore } from '../session/session-store';
import { createDay } from './day';
import { createDocumentOpener } from './documents';
import { clearingDay, createDayStore } from './day-store';
import { createDeviceStore } from './device-store';
import { packOf, todayOf } from './fixtures';
import { createPackStore } from './pack-store';
import { createPacks } from './packs';

const NOW = new Date('2026-12-23T08:00:00.000Z');
const MIDNIGHT = new Date('2026-12-23T23:00:00.000Z');
const HOUR = 60 * 60 * 1000;
beforeEach(() => void jest.useFakeTimers({ now: NOW }));
afterEach(() => void jest.useRealTimers());

const ONE = 'c0000000-0000-4000-8000-000000000001';
const TWO = 'c0000000-0000-4000-8000-000000000002';
const THREE = 'c0000000-0000-4000-8000-000000000003';
const anna = { userId: ANNA, organizationId: ORGANIZATION };

/** A day with these jobs. */
function dayWith(jobIds: readonly string[], version = '1', owner = anna): FieldSyncToday {
  const day = todayOf(owner.userId, owner.organizationId);
  const assignments = day.assignments.flatMap((assignment) =>
    jobIds.map((jobId) => ({ ...assignment, jobId })),
  );
  return { ...day, version, assignments };
}

type Request = ReturnType<typeof createFieldSyncClient>['request'];
type Reply = 'offline' | 'failed' | 'forbidden' | FieldWorkPack;

/** The server of `session`: it has `day`, and answers a job with `reply`. */
function serverOf(session: AppSession) {
  const server: {
    day: (owner: typeof anna) => FieldSyncToday | 'offline';
    reply: (jobId: string, owner: typeof anna) => Reply | Promise<Reply>;
    asked: string[];
  } = {
    day: (owner) => dayWith([ONE, TWO], '1', owner),
    reply: (jobId, owner) => packOf(jobId, owner),
    asked: [],
  };
  const request: Request = async (binding, { path, onForbidden }, schema) => {
    const owner = { userId: binding.userId, organizationId: binding.organizationId ?? '' };
    const jobId = path.split('/jobs/')[1];
    if (jobId) server.asked.push(jobId);
    const reply = await (jobId ? server.reply(jobId, owner) : server.day(owner));
    if (!session.isLive(binding)) return { kind: 'ended' };
    if (reply === 'forbidden') {
      // As the client does it: a refusal lets the app ask who the person still is.
      await onForbidden?.();
      session.checked(binding, meOf(binding.userId, owner.organizationId));
      return { kind: 'refused', status: 403, verdict: { outcome: 'rejected', code: 'forbidden' } };
    }
    return typeof reply === 'string' ? { kind: reply } : { kind: 'ok', value: schema.parse(reply) };
  };
  return { server, request };
}

const keptOn = (phone: ReturnType<typeof newPhone>): unknown[] =>
  phone.database.phone.file?.sqlite.query('SELECT job_id FROM work_packs ORDER BY job_id').values().flat() ??
  [];

/** The app on `phone` with a scripted clock. A second one is a restart. */
function app(phone = newPhone()) {
  const { auth } = scriptedAuth({
    signIn: async (email) => ({
      kind: 'session',
      tokens: tokensOf(email.startsWith('ben') ? BEN : ANNA, 'token'),
    }),
  });
  const device = createDeviceStore(phone.database.parts);
  const dayStore = createDayStore(device);
  const store = createPackStore(device);
  const session = createSession({ store: clearingDay(createSessionStore(phone.vault), dayStore), auth });
  const { server, request } = serverOf(session);
  const day = createDay({ session, request, store: dayStore });
  const clock = scriptedClock();
  const packs = createPacks({ session, request, store, day, clock });
  /** What a return to the app does, or its first check. */
  const checked = async (answer: 'confirmed' | 'offline' = 'confirmed'): Promise<void> => {
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    session.checked(
      binding,
      answer === 'confirmed' ? meOf(binding.userId, binding.organizationId ?? undefined) : answer,
    );
    await rest();
  };
  const signIn = async (name = 'anna'): Promise<void> => {
    await session.signIn(`${name}@example.test`, 'x');
    await checked();
  };
  const kept = () => keptOn(phone);
  return { phone, server, request, store, dayStore, session, day, clock, packs, checked, signIn, kept };
}

/** Anna's shift. She works on `ONE`. */
const STARTED = '2026-12-23T05:00:00.000Z';
const ON_ONE = { ...WORKING, activeJobId: ONE, clockInTime: STARTED } satisfies LiveClockState;
/** Anna's break from the job `ONE`: the server names the job until the office finishes or parks it. */
const PAUSED = {
  ...ON_ONE,
  activeJobId: null,
  currentActivity: { kind: 'break', allocationKind: 'none' },
  resumeActivity: { kind: 'work', allocationKind: 'job', jobId: ONE },
} satisfies LiveClockState;
const WITHHELD: LiveClockState = {
  ...PAUSED,
  resumeActivity: { kind: 'work', allocationKind: 'unallocated', jobId: null },
  pausedJobId: ONE,
};

/** Several answers follow each other here. */
async function rest(): Promise<void> {
  for (let turn = 0; turn < 8; turn += 1) await settled();
}

type ClockPart = Parameters<typeof createPacks>[0]['clock'];
type ShownClock = ReturnType<ClockPart['state']>;
/** A clock that shows nothing until a test names the job it runs on, or null for a clocked-out person. */
function scriptedClock() {
  const listeners = new Set<() => void>();
  const showing = (shown: Partial<ShownClock['shown']>): ShownClock => ({
    shown: { ...NOTHING_SHOWN.shown, ...shown },
    ready: true,
    confirmed: null,
    nothingWaits: true,
    failed: false,
    unsaved: null,
    wrongClock: null,
  });
  let shown = showing({});
  const part: ClockPart = {
    state: () => shown,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  const change = async (next: ShownClock) => {
    shown = next;
    for (const listener of listeners) listener();
    await rest();
  };
  const runOn = (jobId: string | null, shownPart: Partial<ShownClock['shown']> = {}) =>
    change(showing({ state: jobId ? { ...ON_ONE, activeJobId: jobId } : CLOCKED_OUT, ...shownPart }));
  /** The server's clock cannot be read, and the phone keeps none. */
  const fail = () => change({ ...showing({}), failed: true });
  return { ...part, runOn, fail };
}

describe('the kept packs', () => {
  test("only their person reads them, and only in their organization; anybody else's go", async () => {
    for (const other of [{ userId: BEN }, { organizationId: OTHER_ORGANIZATION }]) {
      const { store, kept } = app();
      await store.save(packOf(ONE), '1');
      expect(await store.read(anna, ONE)).toEqual(packOf(ONE));
      expect(await store.read({ ...anna, ...other }, ONE)).toBeNull();
      expect(await store.kept({ ...anna, ...other })).toEqual([]);
      expect(kept()).toEqual([]);
    }
  });

  test('a pack is there until its end, and the next look deletes it from the file', async () => {
    const { store, kept } = app();
    await store.save(packOf(ONE), '1');
    jest.setSystemTime(MIDNIGHT.getTime() - 1);
    expect(await store.read(anna, ONE)).not.toBeNull();
    jest.setSystemTime(MIDNIGHT);
    expect(await store.read(anna, ONE)).toBeNull();
    expect(await store.kept(anna)).toEqual([]);
    expect(kept()).toEqual([]);
  });

  test('a pack in a shape this version does not know is none', async () => {
    const { store, phone } = app();
    await store.save(packOf(ONE), '1');
    phone.database.phone.file?.sqlite.run(`UPDATE work_packs SET pack = '{"version":"1"}'`);
    expect(await store.read(anna, ONE)).toBeNull();
  });
});

describe('a visit without signal', () => {
  for (const jobId of [ONE, TWO]) {
    test(`the running job waits for stored refusals, then ${jobId === ONE ? 'hides' : 'shows'} its pack`, async () => {
      const first = app();
      await first.signIn();
      await first.packs.refuse(ONE);
      // Reproduce a file where the refusal survived but the old pack was never redacted or deleted.
      await first.store.save(packOf(ONE), '1');
      const again = app(first.phone);
      again.server.reply = () => 'offline';
      let reads = 0;
      first.phone.database.phone.meddle = (sql) => {
        if (sql.includes('json_each')) throw new Error('database is locked');
        if (sql.startsWith('SELECT pack FROM')) reads += 1;
      };
      await again.session.restore();
      again.packs.watch(jobId);
      await again.checked('offline');
      await again.clock.runOn(jobId);
      expect(again.packs.state(jobId).pack).toBeNull();
      expect(reads).toBe(0);
      first.phone.database.phone.meddle = () => undefined;
      await again.checked('offline');
      expect(again.packs.state(jobId)).toMatchObject(
        jobId === ONE ? { pack: null, noAnswer: 'gone' } : { pack: packOf(TWO), noAnswer: 'offline' },
      );
    });
  }

  test('a visit opened during restore shows its pack when the stored day arrives', async () => {
    const first = app();
    await first.signIn();
    const again = app(first.phone);
    again.server.reply = () => 'offline';
    await again.session.restore();
    expect(again.day.state().day).toBeNull();
    again.packs.watch(ONE);
    await rest();
    expect(again.day.state().day).toEqual(dayWith([ONE, TWO]));
    expect(again.packs.state(ONE)).toMatchObject({ pack: packOf(ONE), noAnswer: 'offline' });
    expect(again.server.asked).toEqual([ONE]);
  });

  test('an open visit recovers its overnight pack when the clock loads offline', async () => {
    const first = app();
    await first.signIn();
    const longer = { ...packOf(ONE), validUntil: '2026-12-24T05:00:00.000Z' };
    await first.store.save(longer, '1');
    jest.setSystemTime(MIDNIGHT);
    const again = app(first.phone);
    again.server.reply = () => 'offline';
    await again.session.restore();
    again.packs.watch(ONE);
    await again.checked('offline');
    expect(again.packs.state(ONE).pack).toBeNull();
    await again.clock.runOn(ONE);
    expect(again.packs.state(ONE)).toMatchObject({ pack: longer, noAnswer: 'offline' });
  });

  test('opens after a restart although the person never opened it before', async () => {
    const first = app();
    await first.signIn();
    expect(first.kept()).toEqual([ONE, TWO]);
    const again = app(first.phone);
    again.server.reply = () => 'offline';
    again.server.day = () => 'offline';
    await again.session.restore();
    await rest();
    again.packs.watch(TWO);
    await rest();
    expect(again.packs.state(TWO)).toEqual({
      pack: packOf(TWO),
      loading: false,
      noAnswer: 'offline',
      notStored: false,
    });
  });

  test('says so when the phone has no pack, and shows it once signal is back', async () => {
    const running = app();
    running.server.reply = () => 'offline';
    await running.signIn();
    // The first request without signal ends the round.
    expect(running.server.asked).toEqual([ONE]);
    running.packs.watch(TWO);
    await rest();
    expect(running.packs.state(TWO)).toMatchObject({ pack: null, loading: false, noAnswer: 'offline' });
    running.server.reply = (jobId, owner) => packOf(jobId, owner);
    await running.checked();
    expect(running.packs.state(TWO)).toMatchObject({ pack: packOf(TWO), noAnswer: null });
    expect(running.kept()).toEqual([ONE, TWO]);
  });
});

describe('what the packs ask the server', () => {
  test('one request for each job of a new day, and none on a return the same morning', async () => {
    const running = app();
    await running.signIn();
    expect(running.server.asked).toEqual([ONE, TWO]);
    jest.setSystemTime(NOW.getTime() + 3 * HOUR - 1);
    await running.checked();
    await running.checked();
    expect(running.server.asked).toHaveLength(2);
    jest.setSystemTime(NOW.getTime() + 3 * HOUR);
    await running.checked();
    expect(running.server.asked).toEqual([ONE, TWO, ONE, TWO]);
  });

  test('a changed day asks for its jobs again', async () => {
    const running = app();
    await running.signIn();
    running.server.day = () => dayWith([ONE, TWO], '2');
    await running.checked();
    expect(running.server.asked).toEqual([ONE, TWO, ONE, TWO]);
  });

  test('an opened visit asks once, also with two screens on it, and again once the person comes back', async () => {
    const running = app();
    await running.signIn();
    const close = running.packs.watch(ONE);
    running.packs.watch(ONE);
    await rest();
    expect(running.server.asked).toEqual([ONE, TWO, ONE]);
    running.session.setForeground(false);
    running.session.setForeground(true);
    await running.checked();
    expect(running.server.asked).toEqual([ONE, TWO, ONE, ONE]);
    close();
    expect(running.packs.state(ONE).pack).not.toBeNull();
  });

  test('a job that starts asks once, after the server recorded it', async () => {
    const running = app();
    await running.signIn();
    await running.clock.runOn(null);
    await running.clock.runOn(ONE, { marker: 'sending' });
    await running.clock.runOn(ONE, { settling: true });
    expect(running.server.asked).toHaveLength(2);
    await running.clock.runOn(ONE);
    await running.clock.runOn(ONE);
    expect(running.server.asked).toEqual([ONE, TWO, ONE]);
  });

  for (const fault of ['a failed answer', 'a locked store']) {
    test(`a job that starts asks again after ${fault}`, async () => {
      const { signIn, clock, server, phone } = app();
      await signIn();
      await clock.runOn(null);
      if (fault === 'a failed answer') server.reply = () => 'failed';
      else
        phone.database.phone.meddle = (sql) => {
          if (sql.includes('work_packs')) throw new Error('database is locked');
        };
      await clock.runOn(ONE);
      server.reply = (jobId) => packOf(jobId);
      phone.database.phone.meddle = () => undefined;
      const before = server.asked.length;
      await clock.runOn(ONE);
      await clock.runOn(ONE);
      expect(server.asked.slice(before)).toEqual([ONE]);
    });
  }

  test('an address that names no job asks nothing', async () => {
    const running = app();
    await running.signIn();
    running.packs.watch('../me');
    await running.packs.reload('../me');
    await running.checked();
    expect(running.packs.state('../me')).toMatchObject({ pack: null, loading: false, noAnswer: 'gone' });
    expect(running.server.asked).toEqual([ONE, TWO]);
  });
});

describe('a job that is no longer theirs', () => {
  test('a refusal learned from the day clears an open pack and its document access', async () => {
    const { signIn, packs, day } = app();
    await signIn();
    packs.watch(THREE);
    await rest();
    expect(packs.documentAccess(THREE)).toBeDefined();
    const writing = day.refuseJob(THREE);
    expect(packs.state(THREE)).toMatchObject({ pack: null, noAnswer: 'gone' });
    expect(packs.documentAccess(THREE)).toBeUndefined();
    await writing;
  });

  test('leaves the screen and the file at once, and is not asked for again with the same day', async () => {
    const running = app();
    await running.signIn();
    running.packs.watch(ONE);
    await rest();
    running.server.reply = (jobId, owner) => (jobId === ONE ? 'forbidden' : packOf(jobId, owner));
    running.server.asked = [];
    await running.packs.reload(ONE);
    await rest();
    // The refusal had the app check the person and load the day anew.
    expect(running.packs.state(ONE)).toMatchObject({ pack: null, loading: false, noAnswer: 'gone' });
    expect(running.kept()).toEqual([TWO]);
    expect(running.server.asked).toEqual([ONE]);
  });

  test('goes from the file with the day that no longer names it, also unopened', async () => {
    const running = app();
    await running.signIn();
    await running.clock.runOn(null);
    running.server.day = () => dayWith([TWO], '2');
    await running.checked();
    expect(running.kept()).toEqual([TWO]);
  });

  test('shows with signal when it is not planned today, and is not kept', async () => {
    const running = app();
    await running.signIn();
    await running.clock.runOn(null);
    running.packs.watch(THREE);
    await rest();
    expect(running.packs.state(THREE)).toMatchObject({
      pack: packOf(THREE),
      noAnswer: null,
      notStored: false,
    });
    expect(running.kept()).toEqual([ONE, TWO]);
  });
});

describe('the end of the day', () => {
  test('takes an open pack off the screen the moment it ends', async () => {
    const running = app();
    await running.signIn();
    running.packs.watch(ONE);
    await rest();
    running.server.reply = () => 'offline';
    running.server.day = () => 'offline';
    jest.setSystemTime(MIDNIGHT);
    jest.advanceTimersByTime(MIDNIGHT.getTime() - NOW.getTime());
    expect(running.packs.state(ONE).pack).toBeNull();
    await rest();
    expect(running.packs.state(ONE)).toMatchObject({ pack: null, loading: false, noAnswer: 'offline' });
    expect(running.kept()).toEqual([]);
  });

  test('shows no ended pack on the return of a phone that slept past its end', async () => {
    const running = app();
    await running.signIn();
    running.packs.watch(ONE);
    await rest();
    running.server.reply = () => 'offline';
    // The clock moves on, and the timers of a sleeping app do not.
    jest.setSystemTime(MIDNIGHT);
    await running.checked('offline');
    expect(running.packs.state(ONE).pack).toBeNull();
  });

  test('leaves the pack of the job the clock runs on, as long as the server allows it', async () => {
    const running = app();
    const longer = { ...packOf(ONE), validUntil: '2026-12-24T05:00:00.000Z' };
    await running.signIn();
    running.server.reply = (jobId, owner) => (jobId === ONE ? longer : packOf(jobId, owner));
    await running.clock.runOn(ONE);
    jest.setSystemTime(MIDNIGHT);
    running.server.day = () => ({ ...dayWith([]), validUntil: '2026-12-24T23:00:00.000Z' });
    await running.checked();
    expect(running.kept()).toEqual([ONE]);
    running.packs.watch(ONE);
    await rest();
    expect(running.packs.state(ONE).pack).toEqual(longer);
    await running.clock.runOn(null);
    expect(running.kept()).toEqual([]);
  });
});

describe('whose packs they are', () => {
  test("another person's, organization's or job's pack is neither shown nor kept", async () => {
    const foreign = [
      packOf(ONE, { ...anna, userId: BEN }),
      packOf(ONE, { ...anna, organizationId: OTHER_ORGANIZATION }),
      packOf(THREE),
    ];
    for (const pack of foreign) {
      const running = app();
      running.server.reply = () => pack;
      await running.signIn();
      running.packs.watch(ONE);
      await rest();
      expect(running.packs.state(ONE)).toMatchObject({ pack: null, loading: false, noAnswer: 'failed' });
      expect(running.kept()).toEqual([]);
    }
  });

  test('a sign-out at any moment of the answer and its storing leaves no pack', async () => {
    for (let steps = 0; steps < 60; steps += 1) {
      const running = app();
      await running.signIn();
      running.packs.watch(ONE);
      await rest();
      const answer = Promise.withResolvers<Reply>();
      running.server.reply = () => answer.promise;
      void running.packs.reload(ONE);
      await rest();
      answer.resolve({ ...packOf(ONE), version: '2' });
      for (let step = 0; step < steps; step += 1) await Promise.resolve();
      running.session.signOutHere();
      await rest();
      expect(running.packs.state(ONE).pack, `after ${steps} steps`).toBeNull();
      expect(running.kept(), `after ${steps} steps`).toEqual([]);
    }
  });

  test('a renewal waits for an answer already on its way and asks once more, for that one may be older', async () => {
    const running = app();
    await running.signIn();
    const older = Promise.withResolvers<Reply>();
    running.server.reply = () => older.promise;
    void running.packs.reload(ONE);
    running.server.asked = [];
    const renewed = running.packs.renew(ONE);
    await rest();
    expect(running.server.asked).toEqual([]);
    running.server.reply = () => ({ ...packOf(ONE), version: '2' });
    older.resolve(packOf(ONE));
    expect(await renewed).toBe('ok');
    expect(running.server.asked).toEqual([ONE]);
    expect((await running.store.read(anna, ONE))?.version).toBe('2');
  });

  test('a change of organization leaves nothing of the old one, and an open visit asks in the new one', async () => {
    const running = app();
    await running.signIn();
    running.packs.watch(ONE);
    await rest();
    running.server.reply = () => 'offline';
    running.server.day = () => 'offline';
    const binding = running.session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    running.session.choose(binding, meOf(ANNA, OTHER_ORGANIZATION));
    expect(running.packs.state(ONE).pack).toBeNull();
    await rest();
    expect(running.packs.state(ONE)).toMatchObject({ pack: null, noAnswer: 'offline' });
    expect(running.kept()).toEqual([]);
  });

  test("the next person never sees the last one's pack", async () => {
    const running = app();
    await running.signIn();
    running.packs.watch(ONE);
    await rest();
    running.session.signOutHere();
    running.server.reply = () => 'offline';
    await running.signIn('ben');
    expect(running.packs.state(ONE)).toMatchObject({ pack: null, noAnswer: 'offline' });
    expect(running.kept()).toEqual([]);
  });
});

describe('a store that fails', () => {
  for (const next of ['another refusal', 'a day save']) {
    test(`${next} redacts a pack left readable by a failed refusal`, async () => {
      const { signIn, phone, store, dayStore, packs } = app();
      await signIn();
      let locked = true;
      phone.database.phone.meddle = (sql) => {
        if (locked && sql.startsWith('UPDATE work_packs')) throw new Error('database is locked');
        if (sql.startsWith('DELETE FROM work_packs WHERE user_id')) throw new Error('device busy');
      };
      await packs.refuse(ONE);
      expect(await store.read(anna, ONE)).toEqual(packOf(ONE));
      locked = false;
      if (next === 'another refusal') await packs.refuse(TWO);
      else await dayStore.save({ day: dayWith([TWO]), confirmedAt: null }, [ONE]);
      expect(await store.read(anna, ONE)).toBeNull();
      expect(await store.read(anna, TWO)).toEqual(next === 'another refusal' ? null : packOf(TWO));
    });
  }

  test('damaged refusals keep every stored pack hidden, and the server still shows one', async () => {
    const first = app();
    await first.signIn();
    const again = app(first.phone);
    again.server.reply = () => 'offline';
    first.phone.database.phone.meddle = (sql) => {
      if (sql.includes('json_each')) throw new Error('Error code 11: database disk image is malformed');
    };
    await again.session.restore();
    again.packs.watch(ONE);
    await again.checked('offline');
    await again.clock.runOn(ONE);
    expect(again.day.state().storage).toBe('unreadable');
    expect(again.packs.state(ONE).pack).toBeNull();
    expect(again.packs.documentAccess(ONE)).toBeUndefined();
    again.server.reply = (jobId) => packOf(jobId);
    await again.packs.reload(ONE);
    expect(again.packs.state(ONE).pack).toEqual(packOf(ONE));
  });

  test('a day answered while refusals were damaged is stored without the refused job once they are read', async () => {
    const first = app();
    await first.signIn();
    await first.packs.refuse(ONE);
    const again = app(first.phone);
    again.server.reply = () => 'offline';
    first.phone.database.phone.meddle = (sql) => {
      if (sql.includes('json_each(snapshot'))
        throw new Error('Error code 11: database disk image is malformed');
    };
    await again.session.restore();
    await again.checked();
    first.phone.database.phone.meddle = () => undefined;
    await again.checked('offline');
    expect(again.day.state().day).toEqual(dayWith([TWO]));
    expect((await again.dayStore.read(anna))?.day).toEqual(dayWith([TWO]));
  });

  for (const after of ['a second offline check', 'another refusal', 'the tap for a new store']) {
    test(`damaged refusals that can be read again survive ${after}`, async () => {
      const first = app();
      await first.signIn();
      await first.packs.refuse(ONE);
      // The refusal survived, but the old pack was never redacted.
      await first.store.save(packOf(ONE), '1');
      const again = app(first.phone);
      again.server.day = () => 'offline';
      again.server.reply = () => 'offline';
      first.phone.database.phone.meddle = (sql) => {
        if (sql.includes('json_each(snapshot'))
          throw new Error('Error code 11: database disk image is malformed');
      };
      await again.session.restore();
      await again.checked('offline');
      if (after === 'a second offline check') await again.checked('offline');
      if (after === 'another refusal') await again.packs.refuse(TWO);
      first.phone.database.phone.meddle = () => undefined;
      if (after === 'the tap for a new store') {
        await again.day.startNewStore();
        await again.clock.runOn(ONE);
        again.packs.watch(ONE);
        await rest();
        expect(again.packs.state(ONE).pack).toBeNull();
      }
      expect(await again.dayStore.refusals(anna)).toContain(ONE);
    });
  }

  test('a new try without signal shows the kept pack that the first look could not read', async () => {
    const first = app();
    await first.signIn();
    const again = app(first.phone);
    again.server.day = () => 'offline';
    again.server.reply = () => 'offline';
    await again.session.restore();
    await again.checked('offline');
    first.phone.database.phone.meddle = (sql) => {
      if (sql.includes('work_packs')) throw new Error('database is locked');
    };
    again.packs.watch(ONE);
    await rest();
    expect(again.packs.state(ONE).pack).toBeNull();
    first.phone.database.phone.meddle = () => undefined;
    await again.packs.reload(ONE);
    expect(again.packs.state(ONE)).toMatchObject({ pack: packOf(ONE), noAnswer: 'offline' });
  });

  test('still shows what the server answers, says it is not kept, and heals with the next answer', async () => {
    const running = app();
    await running.signIn();
    running.phone.database.phone.meddle = (sql) => {
      if (sql.includes('work_packs')) throw new Error('disk I/O error');
    };
    running.packs.watch(ONE);
    await rest();
    expect(running.packs.state(ONE)).toMatchObject({ pack: packOf(ONE), noAnswer: null, notStored: true });
    running.phone.database.phone.meddle = () => undefined;
    await running.packs.reload(ONE);
    expect(running.packs.state(ONE)).toMatchObject({ notStored: false });
  });

  test('is not asked to take the packs nobody opened', async () => {
    const running = app();
    running.phone.database.phone.meddle = (sql) => {
      if (sql.includes('work_packs')) throw new Error('disk I/O error');
    };
    await running.signIn();
    expect(running.server.asked).toEqual([]);
  });
});

describe('changes while an Einsatz is open', () => {
  test('a reverted address is fetched again after the intervening pack arrives', async () => {
    const { signIn, packs, server, checked, store } = app();
    const original = packOf(ONE);
    const changed = { ...original, version: '2', job: { ...original.job, siteAddress: 'Gartenweg 5' } };
    server.day = () => dayWith([ONE]);
    await signIn();
    packs.watch(ONE);
    await rest();
    const pending = Promise.withResolvers<Reply>();
    server.asked = [];
    server.reply = () => (server.asked.length === 1 ? pending.promise : original);
    server.day = () => dayWith([ONE], '2');
    await checked();
    server.day = () => dayWith([ONE]);
    await checked();
    expect(server.asked).toEqual([ONE]);
    pending.resolve(changed);
    await rest();
    expect(server.asked).toEqual([ONE, ONE]);
    expect(packs.state(ONE).pack).toEqual(original);
    expect(await store.read(anna, ONE)).toEqual(original);
  });

  test('an older answer that ends before its turn still leads to a fresh pack', async () => {
    const { signIn, packs, server, checked, store } = app();
    const original = packOf(TWO);
    const changed = { ...original, version: '2', job: { ...original.job, siteAddress: 'Gartenweg 5' } };
    await signIn();
    const [first, second] = [Promise.withResolvers<Reply>(), Promise.withResolvers<Reply>()];
    server.asked = [];
    server.reply = (jobId) => {
      if (server.asked.length > 2) return packOf(jobId);
      return jobId === ONE ? first.promise : second.promise;
    };
    server.day = () => dayWith([ONE, TWO], '2');
    await checked();
    const close = packs.watch(TWO);
    await rest();
    expect(server.asked).toEqual([ONE, TWO]);
    close();
    server.day = () => dayWith([ONE, TWO]);
    // The round of the reverted day waits for the first job while the second one is answered.
    await checked();
    second.resolve(changed);
    await rest();
    first.resolve(packOf(ONE));
    await rest();
    expect(server.asked.toSorted()).toEqual([ONE, ONE, TWO, TWO]);
    expect(await store.read(anna, TWO)).toEqual(original);
  });

  for (const source of ['pack', 'document']) {
    test(`a late ${source} refusal from an older day cannot hide the job that was assigned again`, async () => {
      const { signIn, session, packs, day, server, checked, request } = app();
      server.day = () => dayWith([ONE], '2');
      await signIn();
      packs.watch(ONE);
      await rest();
      const pending = Promise.withResolvers<Reply>();
      server.asked = [];
      server.reply = () => (server.asked.length === 1 ? pending.promise : packOf(ONE));
      const open = createDocumentOpener({ session, request, packs, openAddress: () => Promise.resolve() });
      const asked = source === 'pack' ? packs.reload(ONE) : open(ONE, 'any', () => true);
      await rest();
      server.day = () => dayWith([ONE], '3');
      await checked();
      pending.resolve('forbidden');
      await asked;
      await rest();
      expect(day.refusedFor(ONE)).toBeUndefined();
      expect(day.state().day).toEqual(dayWith([ONE], '3'));
      expect(packs.state(ONE).pack).toEqual(packOf(ONE));
    });
  }

  test('a failed recheck of an older day cannot suppress the latest access check', async () => {
    const { signIn, packs, day, server, checked } = app();
    server.day = () => dayWith([ONE]);
    await signIn();
    await packs.refuse(ONE);
    const pending = Promise.withResolvers<Reply>();
    const latest = Promise.withResolvers<Reply>();
    server.asked = [];
    server.reply = () => (server.asked.length === 1 ? pending.promise : latest.promise);
    server.day = () => dayWith([ONE], '2');
    await checked();
    server.day = () => dayWith([ONE], '3');
    await checked();
    expect(server.asked).toEqual([ONE]);
    expect(day.state().day?.assignments).toEqual([]);
    pending.resolve('failed');
    await rest();
    expect(server.asked).toEqual([ONE, ONE]);
    expect(day.state().day?.assignments).toEqual([]);
    latest.resolve(packOf(ONE));
    await rest();
    expect(day.state().day).toEqual(dayWith([ONE], '3'));
  });

  test('a changed day fetches the new address after a pending pack request', async () => {
    const { signIn, packs, server, checked, store } = app();
    await signIn();
    const pending = Promise.withResolvers<Reply>();
    const old = packOf(ONE);
    const siteAddress = 'Gartenweg 5';
    const changed = { ...old, version: '2', job: { ...old.job, siteAddress } };
    server.asked = [];
    server.reply = () => (server.asked.length === 1 ? pending.promise : changed);
    packs.watch(ONE);
    const next = dayWith([ONE], '2');
    server.day = () => ({ ...next, assignments: next.assignments.map((job) => ({ ...job, siteAddress })) });
    await checked();
    expect(server.asked).toEqual([ONE]);
    pending.resolve(old);
    await rest();
    expect(server.asked).toEqual([ONE, ONE]);
    expect(packs.state(ONE).pack?.job.siteAddress).toBe(siteAddress);
    expect(await store.read(anna, ONE)).toEqual(changed);
  });

  test('an offline membership check retries a locked refusal before restart', async () => {
    const running = app();
    await running.signIn();
    running.packs.watch(ONE);
    await rest();
    let locked = true;
    running.phone.database.phone.meddle = (sql) => {
      if (locked && sql.startsWith('UPDATE work_packs')) {
        locked = false;
        throw new Error('database is locked');
      }
      if (sql.startsWith('DELETE FROM work_packs WHERE user_id')) throw new Error('device busy');
    };
    const writing = running.packs.refuse(ONE);
    expect(running.packs.state(ONE).pack).toBeNull();
    expect(running.day.state().day?.assignments.map(({ jobId }) => jobId)).toEqual([TWO]);
    await running.checked('offline');
    await writing;
    expect(locked).toBe(false);
    expect(await running.store.read(anna, ONE)).toBeNull();
    expect(running.day.state().storage).toBe('ok');
    const again = app(running.phone);
    again.server.reply = () => 'offline';
    await again.session.restore();
    await again.checked('offline');
    expect(again.day.state().day?.assignments.map(({ jobId }) => jobId)).toEqual([TWO]);
    expect(again.packs.state(ONE).noAnswer).toBe('gone');
  });

  test('a removed assignment hides the open pack and checks access again', async () => {
    const { signIn, packs, server, checked } = app();
    await signIn();
    packs.watch(ONE);
    await rest();
    server.day = () => dayWith([TWO], '2');
    server.asked = [];
    server.reply = () => 'offline';
    await checked();
    expect(packs.state(ONE).pack).toBeNull();
    expect(server.asked).toContain(ONE);
  });

  test('a refusal hides the cached pack and assignment on reopen, even when deletion fails', async () => {
    const { signIn, packs, phone, server, checked, kept } = app();
    await signIn();
    const close = packs.watch(ONE);
    await rest();
    phone.database.phone.meddle = (sql) => {
      if (sql.includes('DELETE FROM work_packs WHERE user_id')) throw new Error('disk I/O error');
    };
    server.reply = () => 'forbidden';
    await packs.reload(ONE);
    await rest();
    close();
    expect(packs.state(ONE).noAnswer).toBe('gone');
    server.reply = () => 'offline';
    packs.watch(ONE);
    await rest();
    expect(packs.state(ONE)).toMatchObject({ pack: null, noAnswer: 'gone' });
    phone.database.phone.meddle = () => undefined;
    await checked();
    expect(kept()).toEqual([TWO]);
    server.reply = () => packOf(ONE);
    await packs.reload(ONE);
    expect(packs.state(ONE).pack).toEqual(packOf(ONE));
  });

  test('a refusal invalidates a pack request already in flight', async () => {
    const { signIn, packs, server, kept } = app();
    await signIn();
    const late = Promise.withResolvers<Reply>();
    server.reply = () => late.promise;
    packs.watch(ONE);
    await rest();
    await packs.refuse(ONE);
    late.resolve(packOf(ONE));
    await rest();
    expect(packs.state(ONE)).toMatchObject({ pack: null, noAnswer: 'gone' });
    expect(kept()).toEqual([TWO]);
  });

  test('a clock-out before midnight ends the overnight exception even without signal', async () => {
    const { signIn, packs, clock, server, checked, kept } = app();
    await signIn();
    packs.watch(ONE);
    await rest();
    server.reply = () => ({ ...packOf(ONE), validUntil: '2026-12-24T05:00:00.000Z' });
    await clock.runOn(ONE);
    await clock.runOn(null);
    expect(packs.state(ONE).pack).not.toBeNull();
    server.reply = () => 'offline';
    jest.setSystemTime(MIDNIGHT);
    await checked('offline');
    expect(kept()).toEqual([]);
    expect(packs.state(ONE).pack).toBeNull();
  });

  test('a pack requested before clock-in cannot absorb the refresh after the recorded start', async () => {
    const { signIn, packs, clock, server } = app();
    await signIn();
    const late = Promise.withResolvers<Reply>();
    server.asked = [];
    const longer = { ...packOf(ONE), validUntil: '2026-12-24T05:00:00.000Z' };
    server.reply = () => (server.asked.length === 1 ? late.promise : longer);
    packs.watch(ONE);
    await clock.runOn(ONE);
    late.resolve(packOf(ONE));
    await rest();
    expect(server.asked).toEqual([ONE, ONE]);
    expect(packs.state(ONE).pack).toEqual(longer);
  });
});

describe('the end of an exception to today’s assignments', () => {
  test('a restart whose clock cannot be read drops the pack the new day no longer names', async () => {
    const first = app();
    await first.signIn();
    const again = app(first.phone);
    again.server.day = () => dayWith([TWO], '2');
    await again.session.restore();
    await again.checked();
    // The clock may still name the job.
    expect(again.kept()).toEqual([ONE, TWO]);
    await again.clock.fail();
    expect(again.kept()).toEqual([TWO]);
  });

  test('clocking out after a removed assignment hides the open pack and invalidates earlier reads', async () => {
    const { signIn, packs, clock, server, checked, kept } = app();
    await signIn();
    packs.watch(ONE);
    await clock.runOn(ONE);
    server.day = () => dayWith([TWO], '2');
    server.reply = () => 'offline';
    await checked();
    expect(packs.state(ONE).pack).not.toBeNull();
    const late = Promise.withResolvers<Reply>();
    server.reply = () => late.promise;
    const pending = packs.reload(ONE);
    server.reply = () => 'offline';
    await clock.runOn(null);
    late.resolve(packOf(ONE));
    await pending;
    expect(packs.state(ONE).pack).toBeNull();
    expect(kept()).toEqual([TWO]);
  });

  test('a fresh overnight pack never substitutes for the missing new day after clock-out', async () => {
    const { signIn, packs, clock, server, checked, kept } = app();
    await signIn();
    const close = packs.watch(ONE);
    server.reply = () => ({ ...packOf(ONE), validUntil: '2026-12-24T05:00:00.000Z' });
    await clock.runOn(ONE);
    jest.setSystemTime(MIDNIGHT);
    server.day = () => 'offline';
    await checked();
    server.reply = () => ({
      ...packOf(ONE),
      confirmedAt: MIDNIGHT.toISOString(),
      validUntil: '2026-12-24T23:00:00.000Z',
    });
    await packs.reload(ONE);
    expect(packs.state(ONE).pack?.confirmedAt).toBe(MIDNIGHT.toISOString());
    server.reply = () => 'offline';
    await clock.runOn(null);
    expect(packs.state(ONE).pack).toBeNull();
    expect(kept()).toEqual([]);
    close();
    packs.watch(ONE);
    await rest();
    expect(packs.state(ONE).pack).toBeNull();
  });

  test('a second start refreshes after a pending read even with a previous extension', async () => {
    const { signIn, packs, clock, server } = app();
    await signIn();
    packs.watch(ONE);
    server.reply = () => ({ ...packOf(ONE), validUntil: '2026-12-24T05:00:00.000Z' });
    await clock.runOn(ONE);
    await clock.runOn(null);
    const late = Promise.withResolvers<Reply>();
    const next = { ...packOf(ONE), validUntil: '2026-12-24T12:00:00.000Z' };
    server.asked = [];
    server.reply = () => (server.asked.length === 1 ? late.promise : next);
    const pending = packs.reload(ONE);
    await clock.runOn(ONE);
    late.resolve(packOf(ONE));
    await pending;
    await rest();
    expect(server.asked).toEqual([ONE, ONE]);
    expect(packs.state(ONE).pack).toEqual(next);
  });
});

test('a refused assignment leaves every day consumer and stays gone after restart despite failed deletion', async () => {
  const running = app();
  await running.signIn();
  running.packs.watch(ONE);
  await running.clock.runOn(ONE);
  running.phone.database.phone.meddle = (sql) => {
    if (sql.includes('DELETE FROM work_packs WHERE user_id')) throw new Error('device busy');
  };
  await running.packs.refuse(ONE);
  expect(running.day.state().day?.assignments.map((job) => job.jobId)).toEqual([TWO]);
  await running.checked();
  expect(running.day.state().day?.assignments.map((job) => job.jobId)).toEqual([TWO]);
  const again = app(running.phone);
  again.server.day = () => 'offline';
  again.server.reply = () => 'offline';
  await again.session.restore();
  await again.clock.runOn(ONE);
  again.packs.watch(ONE);
  await rest();
  expect(again.day.state().day?.assignments.map((job) => job.jobId)).toEqual([TWO]);
  expect(again.packs.state(ONE).pack).toBeNull();
});

test('a late document cannot open over a job refusal or an update gate', async () => {
  for (const reason of ['forbidden', 'outdated']) {
    const { signIn, session, packs } = app();
    await signIn();
    packs.watch(ONE);
    await rest();
    const pending = Promise.withResolvers<void>();
    const opened: string[] = [];
    const open = createDocumentOpener({
      session,
      packs,
      request: async (_, __, schema) => {
        await pending.promise;
        return {
          kind: 'ok',
          value: schema.parse({
            items: [{ id: 'plan', name: 'Plan.pdf', signedUrl: 'https://files.example.test/plan' }],
            overflow: false,
          }),
        };
      },
      openAddress: async (address) => opened.push(address),
    });
    const waiting = open(ONE, 'plan', () => true);
    const binding = session.binding();
    if (!binding) throw new Error('No session');
    if (reason === 'forbidden') await packs.refuse(ONE);
    else session.checked(binding, 'outdated');
    pending.resolve();
    await waiting;
    expect(opened, reason).toEqual([]);
  }
});

test('even a changed day hides a refused assignment until the job confirms access', async () => {
  const { signIn, packs, day, server, checked } = app();
  await signIn();
  await packs.refuse(ONE);
  server.day = () => dayWith([ONE, TWO], '2');
  const pending = Promise.withResolvers<Reply>();
  server.reply = (jobId) => (jobId === ONE ? pending.promise : packOf(jobId));
  await checked();
  expect(day.state().day?.assignments.map(({ jobId }) => jobId)).toEqual([TWO]);
  pending.resolve(packOf(ONE));
  await rest();
  expect(day.state().day?.assignments.map(({ jobId }) => jobId)).toEqual([ONE, TWO]);
});

test('a job the server allows again stays allowed after a restart, also when the day does not answer', async () => {
  const first = app();
  await first.signIn();
  await first.packs.refuse(ONE);
  await first.packs.refuse(TWO);
  first.server.day = () => 'offline';
  first.packs.watch(ONE);
  await first.packs.reload(ONE);
  await rest();
  expect(await first.dayStore.refusals(anna)).toEqual([TWO]);
});

test('closing a screen cannot keep a pending pack alive past the clock exception', async () => {
  const { signIn, packs, clock, server, checked } = app();
  await signIn();
  const close = packs.watch(ONE);
  await clock.runOn(ONE);
  server.day = () => dayWith([TWO], '2');
  server.reply = () => 'offline';
  await checked();
  const late = Promise.withResolvers<Reply>();
  server.reply = () => late.promise;
  const pending = packs.reload(ONE);
  close();
  server.reply = () => 'offline';
  await clock.runOn(null);
  packs.watch(ONE);
  late.resolve(packOf(ONE));
  await pending;
  await rest();
  expect(packs.state(ONE)).toMatchObject({ pack: null, noAnswer: 'offline' });
});

test('a day answered after restart cannot overrule a refused pack, even across another restart', async () => {
  const first = app();
  await first.signIn();
  await first.packs.refuse(ONE);
  for (const version of ['1', '2']) {
    const again = app(first.phone);
    again.server.day = () => dayWith([ONE, TWO], version);
    again.server.reply = () => 'offline';
    await again.session.restore();
    await again.checked();
    expect(again.day.state().day?.assignments.map(({ jobId }) => jobId)).toEqual([TWO]);
    expect(again.packs.state(ONE).noAnswer).toBe('gone');
  }
  const allowed = app(first.phone);
  await allowed.session.restore();
  await allowed.checked();
  expect(allowed.server.asked).toContain(ONE);
  expect(allowed.day.state().day?.assignments.map(({ jobId }) => jobId)).toEqual([ONE, TWO]);
  const last = app(first.phone);
  await last.session.restore();
  await last.checked('offline');
  expect(last.day.state().day?.assignments.map(({ jobId }) => jobId)).toEqual([ONE, TWO]);
});

test('an unsent clock-out removes the overnight pack from storage and the screen', async () => {
  const { signIn, packs, server, clock, checked, store } = app();
  await signIn();
  server.reply = () => ({ ...packOf(ONE), validUntil: '2026-12-24T05:00:00.000Z' });
  packs.watch(ONE);
  await clock.runOn(ONE);
  jest.setSystemTime(MIDNIGHT);
  server.reply = () => 'offline';
  await checked('offline');
  expect(await store.read(anna, ONE)).not.toBeNull();
  await clock.runOn(null, { marker: 'waiting' });
  expect(packs.state(ONE).pack).toBeNull();
  expect(await store.read(anna, ONE)).toBeNull();
});

describe('a break on a job the server withholds', () => {
  const LONGER = '2026-12-24T05:00:00.000Z';
  const NEXT_DAY = { validUntil: '2026-12-24T23:00:00.000Z' };

  /** Anna works on `ONE` until after midnight, takes a break, and the office finishes the job. */
  async function overnight() {
    const running = app();
    await running.signIn();
    running.server.reply = (jobId) => ({ ...packOf(jobId), validUntil: LONGER });
    await running.clock.runOn(ONE);
    // From the break on the server lets a pack live to the next midnight only.
    running.server.reply = (jobId) => packOf(jobId);
    await running.clock.runOn(ONE, { state: PAUSED });
    await running.clock.runOn(ONE, { state: WITHHELD });
    return running;
  }

  test('keeps its pack beside the day, and asks for it once when the server withholds the job', async () => {
    const { signIn, server, clock, kept } = app();
    await signIn();
    await clock.runOn(ONE);
    await clock.runOn(ONE, { state: PAUSED });
    server.asked = [];
    await clock.runOn(ONE, { state: WITHHELD });
    await clock.runOn(ONE, { state: { ...WITHHELD } });
    expect(server.asked).toEqual([ONE]);
    expect(kept()).toEqual([ONE, TWO]);
  });

  test('opens without signal after midnight, also after a restart', async () => {
    const first = await overnight();
    jest.setSystemTime(MIDNIGHT);
    first.server.day = () => ({ ...dayWith([], '2'), ...NEXT_DAY });
    first.server.reply = () => 'offline';
    await first.checked();
    expect(first.kept()).toEqual([ONE]);

    const again = app(first.phone);
    again.server.day = again.server.reply = () => 'offline';
    await again.session.restore();
    await again.checked('offline');
    await again.clock.runOn(ONE, { state: WITHHELD });
    again.packs.watch(ONE);
    await rest();
    expect(again.packs.state(ONE).pack?.validUntil).toBe(LONGER);
  });

  /** The changed day and its packs arrive while the clock still shows the work a break elsewhere ended. */
  async function beforeTheClock() {
    const running = app();
    await running.signIn();
    running.server.reply = (jobId) => ({ ...packOf(jobId), validUntil: LONGER });
    await running.clock.runOn(ONE);
    running.server.day = () => dayWith([ONE, TWO], '2');
    running.server.reply = (jobId) => packOf(jobId);
    await running.checked();
    return running;
  }

  test('keeps the longer end when the pack arrives before the clock knows of the break', async () => {
    const { clock, store } = await beforeTheClock();
    await clock.runOn(ONE, { state: PAUSED });
    expect((await store.read(anna, ONE))?.validUntil).toBe(LONGER);
  });

  test("takes the server's shorter end again once the clock left the job", async () => {
    const { clock, server, checked, store } = await beforeTheClock();
    await clock.runOn(null);
    server.day = () => dayWith([ONE, TWO], '3');
    await checked();
    expect((await store.read(anna, ONE))?.validUntil).toBe(MIDNIGHT.toISOString());
  });

  test('goes at midnight when the clock turns out to have left the job', async () => {
    const { clock, server, checked, kept } = await beforeTheClock();
    await clock.runOn(null);
    server.day = server.reply = () => 'offline';
    jest.setSystemTime(MIDNIGHT);
    await checked('offline');
    expect(kept()).toEqual([]);
  });

  test('goes after a restart without signal when an unsent tap already left the job', async () => {
    const first = await overnight();
    jest.setSystemTime(MIDNIGHT);
    first.server.day = () => ({ ...dayWith([], '2'), ...NEXT_DAY });
    first.server.reply = () => 'offline';
    await first.checked();

    const again = app(first.phone);
    again.server.day = again.server.reply = () => 'offline';
    await again.session.restore();
    await again.checked('offline');
    expect(again.kept()).toEqual([ONE]);
    await again.clock.runOn(null, { marker: 'waiting' });
    expect(again.kept()).toEqual([]);
  });

  test('goes after a restart when an unsent tap left the job before the day settled as empty', async () => {
    const first = await overnight();
    jest.setSystemTime(MIDNIGHT);
    const again = app(first.phone);
    again.server.day = again.server.reply = () => 'offline';
    await again.session.restore();
    await again.clock.runOn(null, { marker: 'waiting' });
    expect(again.day.state()).toMatchObject({ day: null, loading: true });
    await again.checked('offline');
    expect(again.day.state()).toMatchObject({ day: null, loading: false });
    expect(again.kept()).toEqual([]);
  });

  test('outlives a clock that cannot be read, until an unsent tap shows that it left the job', async () => {
    const first = await overnight();
    first.server.day = () => dayWith([TWO], '2');
    await first.checked();
    const again = app(first.phone);
    again.server.day = again.server.reply = () => 'offline';
    await again.session.restore();
    await again.checked('offline');
    await again.clock.fail();
    expect(again.kept()).toEqual([ONE, TWO]);
    await again.clock.runOn(null, { marker: 'waiting' });
    expect(again.kept()).toEqual([TWO]);
  });

  test.each([
    ['the work without a job', { ...WORKING, activeJobId: null, resumeActivity: WITHHELD.resumeActivity }],
    ['another job', { ...WORKING, activeJobId: THREE }],
    ['the end of the day', CLOCKED_OUT],
  ])('lets the pack go with %s', async (_, state) => {
    const { server, clock, checked, kept } = await overnight();
    jest.setSystemTime(MIDNIGHT);
    server.day = () => ({ ...dayWith([], '2'), ...NEXT_DAY });
    await checked();
    expect(kept()).toEqual([ONE]);
    server.reply = () => 'offline';
    await clock.runOn(null, { state, marker: 'waiting' });
    expect(kept()).toEqual([]);
  });

  test('loses the pack when the server refuses the job as it withholds it', async () => {
    const { signIn, server, clock, packs, kept } = app();
    await signIn();
    await clock.runOn(ONE);
    await clock.runOn(ONE, { state: PAUSED });
    server.reply = (jobId) => (jobId === ONE ? 'forbidden' : packOf(jobId));
    await clock.runOn(ONE, { state: WITHHELD });
    expect(kept()).toEqual([TWO]);
    expect(packs.state(ONE).noAnswer).toBe('gone');
  });

  test('loses the pack when the assignment goes later in the same break', async () => {
    const { signIn, server, clock, checked, packs, kept } = app();
    await signIn();
    await clock.runOn(ONE);
    await clock.runOn(ONE, { state: WITHHELD });
    expect(kept()).toEqual([ONE, TWO]);
    server.day = () => dayWith([TWO], '2');
    server.reply = (jobId) => (jobId === ONE ? 'forbidden' : packOf(jobId));
    await checked();
    expect(kept()).toEqual([TWO]);
    expect(packs.state(ONE).noAnswer).toBe('gone');
  });

  test('leaves nothing for the next person', async () => {
    const { signIn, session, clock, kept, store } = await overnight();
    session.signOutHere();
    await clock.runOn(null, { state: null });
    expect(kept()).toEqual([]);
    await signIn('ben');
    expect(await store.read(anna, ONE)).toBeNull();
  });
});

describe('a pack beside the real clock', () => {
  const LIMIT = new Date('2026-12-24T05:00:00.000Z');
  const NEXT_MIDNIGHT = '2026-12-24T23:00:00.000Z';
  const named = { id: ONE, title: 'Heizung warten' };
  const onOne = {
    clockInTime: STARTED,
    currentActivity: { kind: 'work', allocationKind: 'job', jobId: ONE },
    currentJob: named,
    resumeActivity: { kind: 'work', allocationKind: 'job', jobId: ONE },
    resumeJob: named,
  };
  const paused = {
    ...onOne,
    status: 'on_break',
    currentSegmentId: '60000000-0000-4000-8000-000000000003',
    currentActivity: { kind: 'break', allocationKind: 'none' },
    currentJob: null,
  };
  const withheld = {
    ...paused,
    resumeActivity: { kind: 'work', allocationKind: 'unallocated', jobId: null },
    resumeJob: null,
  };

  /** The app on `phone` with its own clock and store. Only the server is scripted. */
  function real(phone = newPhone()) {
    const { server: access, answers, session, device, client, clock, signIn } = appWithClock(phone);
    // Hours pass here, so a token ends and is renewed.
    answers.refresh = async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'anna') });
    const { server, request } = serverOf(session);
    const store = createPackStore(device);
    const day = createDay({ session, request, store: createDayStore(device) });
    const packs = createPacks({ session, request, store, day, clock });
    /** The person returns to the app. */
    const comeBack = async (): Promise<void> => {
      await client.checkAccess();
      await quiet();
    };
    const runOn = (change: object, version = 4): void => {
      access.clock = (userId, organization) =>
        clockOf(userId, organization, version, { confirmedAt: NOW.toISOString(), ...change });
    };
    return {
      phone,
      server,
      session,
      store,
      day,
      packs,
      clock,
      comeBack,
      runOn,
      signIn: async (): Promise<void> => {
        await signIn('anna');
        await quiet();
      },
      /** Without signal nothing of the server answers. */
      offline: (): void => {
        server.day = server.reply = () => 'offline';
        access.clock = () => 'cut';
        access.me = () => {
          throw new Error('no connection');
        };
      },
      kept: () => keptOn(phone),
    };
  }

  /** A restart without signal. */
  async function restarted({ phone }: { phone: ReturnType<typeof newPhone> }) {
    const again = real(phone);
    again.offline();
    await again.session.restore();
    await again.comeBack();
    return again;
  }

  /** Anna worked on `ONE`, and the server let its pack last as long as her shift may run. */
  async function atWork(start = {}) {
    const running = real();
    running.server.day = () => dayWith([ONE]);
    running.server.reply = (jobId) => ({ ...packOf(jobId), validUntil: LIMIT.toISOString() });
    running.runOn({ ...onOne, ...start }, 3);
    await running.signIn();
    expect((await running.store.read(anna, ONE))?.validUntil).toBe(LIMIT.toISOString());
    return running;
  }

  /** She takes a break, and the office finishes the job. The new day no longer has it. */
  async function pastMidnight(start = {}) {
    const running = await atWork(start);
    running.server.reply = (jobId) => packOf(jobId);
    running.runOn({ ...paused, ...start });
    await running.comeBack();
    running.runOn({ ...withheld, ...start });
    await running.comeBack();
    jest.setSystemTime(MIDNIGHT);
    running.server.day = () => ({ ...dayWith([], '2'), validUntil: NEXT_MIDNIGHT });
    running.server.reply = (jobId) => ({ ...packOf(jobId), validUntil: NEXT_MIDNIGHT });
    await running.comeBack();
    return running;
  }

  test('a break past midnight within 24 hours keeps the interrupted visit without signal', async () => {
    const first = await pastMidnight();
    jest.setSystemTime(LIMIT.getTime() - 1);
    const again = await restarted(first);
    again.packs.watch(ONE);
    await quiet();
    expect(again.packs.state(ONE).pack?.job.id).toBe(ONE);
  });

  test.each([
    ['24 hours', {}],
    [
      '24 hours of a shift with a corrected start',
      { clockInTime: '2026-12-23T06:30:00.000Z', recoveryMeasuredFrom: STARTED },
    ],
  ])('no new day lets a pack that only the clock keeps outlast %s', async (_, start) => {
    const { store, comeBack, kept } = await pastMidnight(start);
    expect((await store.read(anna, ONE))?.validUntil).toBe(LIMIT.toISOString());
    jest.setSystemTime(LIMIT);
    await comeBack();
    expect(kept()).toEqual([]);
    jest.setSystemTime(new Date('2026-12-25T00:00:00.000Z'));
    await comeBack();
    expect(kept()).toEqual([]);
  });

  test('an open visit that only the clock keeps closes after 24 hours without signal', async () => {
    const { packs, offline } = await pastMidnight();
    packs.watch(ONE);
    await quiet();
    expect(packs.state(ONE).pack?.validUntil).toBe(LIMIT.toISOString());
    offline();
    jest.advanceTimersByTime(LIMIT.getTime() - MIDNIGHT.getTime());
    await quiet();
    expect(packs.state(ONE)).toMatchObject({ pack: null, noAnswer: 'offline' });
  });

  test('a pack stored for the day opens no longer than 24 hours once only the clock keeps it', async () => {
    const { phone, store } = await pastMidnight();
    // The job was still in the day when the phone stored this end.
    await store.save({ ...packOf(ONE), validUntil: NEXT_MIDNIGHT }, '2');
    const early = await restarted({ phone });
    early.packs.watch(ONE);
    await quiet();
    expect(early.packs.state(ONE).pack?.validUntil).toBe(LIMIT.toISOString());
    jest.setSystemTime(LIMIT);
    const late = await restarted({ phone });
    late.packs.watch(ONE);
    await quiet();
    expect(late.packs.state(ONE).pack).toBeNull();
    expect(late.kept()).toEqual([]);
  });

  test("a job in the day keeps the server's end, also while the clock is on it", async () => {
    const { server, store, comeBack } = await pastMidnight();
    server.day = () => ({ ...dayWith([ONE], '3'), validUntil: NEXT_MIDNIGHT });
    await comeBack();
    expect((await store.read(anna, ONE))?.validUntil).toBe(NEXT_MIDNIGHT);
    jest.setSystemTime(LIMIT);
    await comeBack();
    expect((await store.read(anna, ONE))?.validUntil).toBe(NEXT_MIDNIGHT);
  });

  test('an open visit that leaves the day during the break takes the end of the clock', async () => {
    const { server, packs, comeBack, offline } = await pastMidnight();
    server.day = () => ({ ...dayWith([ONE], '3'), validUntil: NEXT_MIDNIGHT });
    packs.watch(ONE);
    await comeBack();
    expect(packs.state(ONE).pack?.validUntil).toBe(NEXT_MIDNIGHT);
    server.day = () => ({ ...dayWith([], '4'), validUntil: NEXT_MIDNIGHT });
    server.reply = () => 'offline';
    await comeBack();
    expect(packs.state(ONE).pack?.validUntil).toBe(LIMIT.toISOString());
    offline();
    jest.advanceTimersByTime(LIMIT.getTime() - MIDNIGHT.getTime());
    await quiet();
    expect(packs.state(ONE).pack).toBeNull();
  });

  test('a new day still notices that the job is no longer theirs', async () => {
    const { server, kept, comeBack } = await pastMidnight();
    expect(kept()).toEqual([ONE]);
    server.day = () => ({ ...dayWith([], '3'), validUntil: NEXT_MIDNIGHT });
    server.reply = () => 'forbidden';
    await comeBack();
    expect(kept()).toEqual([]);
  });

  test('a clock that cannot be read for a moment does not cost the later end', async () => {
    const first = await atWork();
    first.runOn(paused);
    await first.comeBack();
    const again = real(first.phone);
    again.server.day = () => dayWith([ONE], '2');
    again.runOn(paused);
    again.phone.database.phone.meddle = (sql) => {
      if (sql.includes('FROM time_events')) throw new Error('database is locked');
    };
    await again.session.restore();
    await again.comeBack();
    expect(again.clock.state()).toMatchObject({ failed: true, shown: { state: null } });
    expect(again.server.asked).toEqual([ONE]);
    again.phone.database.phone.meddle = () => undefined;
    again.offline();
    await again.clock.retry();
    jest.setSystemTime(MIDNIGHT);
    const late = await restarted(again);
    late.packs.watch(ONE);
    await quiet();
    expect(late.packs.state(ONE).pack?.validUntil).toBe(LIMIT.toISOString());
  });

  test('an unsent departure takes the pack once the day can be read again', async () => {
    const first = await atWork();
    jest.setSystemTime(MIDNIGHT);
    first.offline();
    await first.comeBack();
    // The app closes before the departure takes the pack.
    first.phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('DELETE FROM work_packs')) throw new Error('database is locked');
    };
    expect(await first.clock.act(null)).toBe(true);
    await quiet();
    const again = real(first.phone);
    again.offline();
    again.phone.database.phone.meddle = (sql) => {
      if (sql.startsWith('SELECT snapshot FROM day_snapshots')) throw new Error('database is locked');
    };
    await again.session.restore();
    await again.comeBack();
    expect(again.clock.state().shown.state?.isClockedIn).toBe(false);
    expect(again.day.state()).toMatchObject({ day: null, loading: false, storage: 'failed' });
    expect(again.kept()).toEqual([ONE]);
    again.phone.database.phone.meddle = () => undefined;
    await again.comeBack();
    expect(again.day.state().storage).toBe('ok');
    expect(again.kept()).toEqual([]);
  });
});

test('a queued stop and restart on the same job refresh once the new start settles', async () => {
  const { signIn, server, clock, store } = app();
  await signIn();
  await clock.runOn(ONE);
  server.asked = [];
  const extended = { ...packOf(ONE), validUntil: '2026-12-24T05:00:00.000Z' };
  server.reply = () => extended;
  await clock.runOn(null, { marker: 'waiting' });
  await clock.runOn(ONE, { marker: 'waiting' });
  expect(server.asked).toEqual([]);
  await clock.runOn(ONE);
  await clock.runOn(ONE);
  expect(server.asked).toEqual([ONE]);
  expect(await store.read(anna, ONE)).toEqual(extended);
});

for (const mode of ['missing day', 'locked snapshot', 'locked store']) {
  test(`a clock refusal survives restart with a ${mode} until pack access returns`, async () => {
    const first = app();
    if (mode === 'missing day') first.server.day = () => 'offline';
    await first.signIn();
    first.server.reply = () => 'forbidden';
    await first.clock.runOn(ONE);
    expect(first.packs.state(ONE).noAnswer).toBe('gone');
    const again = app(first.phone);
    again.server.reply = () => 'offline';
    first.phone.database.phone.meddle = (sql) => {
      if (
        (mode === 'locked snapshot' && sql.startsWith('SELECT snapshot')) ||
        (mode === 'locked store' && sql.includes('day_snapshots'))
      )
        throw new Error('database is locked');
    };
    const shown: string[] = [];
    again.day.subscribe(() => {
      for (const { jobId } of again.day.state().day?.assignments ?? []) shown.push(jobId);
    });
    await again.session.restore();
    await again.checked();
    expect(shown).not.toContain(ONE);
    first.phone.database.phone.meddle = () => undefined;
    const binding = again.session.binding();
    if (!binding) throw new Error('The session did not survive the restart.');
    again.session.checked(binding, { ...meOf(ANNA), name: 'Anna' });
    await rest();
    expect(again.day.state().day?.assignments.map(({ jobId }) => jobId)).toEqual([TWO]);
    expect(shown).not.toContain(ONE);
    const last = app(first.phone);
    last.server.reply = () => 'offline';
    await last.session.restore();
    await last.checked();
    expect(last.day.state().day?.assignments.map(({ jobId }) => jobId)).toEqual([TWO]);
    last.server.reply = (id) => packOf(id);
    await last.packs.reload(ONE);
    await rest();
    expect(last.day.state().day?.assignments.map(({ jobId }) => jobId)).toEqual([ONE, TWO]);
  });
}

test('a clock check while refusal recovery is blocked preserves unrelated offline packs', async () => {
  const first = app();
  await first.signIn();
  await first.packs.refuse(ONE);
  const again = app(first.phone);
  again.server.day = () => 'offline';
  again.server.reply = () => 'offline';
  first.phone.database.phone.meddle = (sql) => {
    if (sql.includes('json_each')) throw new Error('database is locked');
  };
  await again.session.restore();
  await again.checked();
  expect(again.day.state()).toMatchObject({ day: null, storage: 'failed' });
  first.phone.database.phone.meddle = () => undefined;
  await again.clock.runOn(null);
  await again.day.reload();
  again.packs.watch(TWO);
  await rest();
  expect(again.packs.state(TWO).pack).toEqual(packOf(TWO));
  expect(again.packs.state(ONE).noAnswer).toBe('gone');
});

test('a refusal before the first day arrives cannot renew itself past Berlin midnight', async () => {
  const { phone, server, signIn, clock, day } = app();
  server.day = () => 'offline';
  await signIn();
  server.reply = () => 'forbidden';
  await clock.runOn(ONE);
  const stored = createDayStore(createDeviceStore(phone.database.parts));
  expect(await stored.refusals(anna)).toEqual([ONE]);
  jest.setSystemTime(MIDNIGHT);
  server.day = () => ({
    ...dayWith([], '2'),
    berlinDate: '2026-12-24',
    validUntil: '2026-12-24T23:00:00.000Z',
  });
  await day.reload();
  expect(day.state().day?.version).toBe('2');
  expect(await stored.refusals(anna)).toEqual([]);
  expect(day.refusedFor(ONE)).toBeUndefined();
});

test('a document refusal after Back still removes the offline job', async () => {
  const { signIn, packs, session, server, request, day, store } = app();
  await signIn();
  const close = packs.watch(ONE);
  await rest();
  const late = Promise.withResolvers<Reply>();
  server.reply = () => late.promise;
  const open = createDocumentOpener({ session, packs, request, openAddress: async () => undefined });
  const waiting = open(ONE, 'plan', () => true);
  close();
  server.reply = () => 'offline';
  late.resolve('forbidden');
  await waiting;
  await rest();
  packs.watch(ONE);
  await rest();
  expect(packs.state(ONE).pack).toBeNull();
  expect(day.refusedFor(ONE)).toBeDefined();
  expect(await store.read(anna, ONE)).toBeNull();
});

test('a document refusal counts also when the person’s name changed meanwhile', async () => {
  const { signIn, packs, session, server, request, day, store } = app();
  await signIn();
  const close = packs.watch(ONE);
  await rest();
  const late = Promise.withResolvers<Reply>();
  server.reply = () => late.promise;
  const open = createDocumentOpener({ session, packs, request, openAddress: async () => undefined });
  const waiting = open(ONE, 'plan', () => true);
  close();
  server.reply = () => 'offline';
  const binding = session.binding();
  if (!binding) throw new Error('Nobody is signed in.');
  session.checked(binding, { ...meOf(ANNA), name: 'Anna Neumann' });
  await rest();
  late.resolve('forbidden');
  await waiting;
  await rest();
  packs.watch(ONE);
  await rest();
  expect(packs.state(ONE).pack).toBeNull();
  expect(day.refusedFor(ONE)).toBeDefined();
  expect(await store.read(anna, ONE)).toBeNull();
});

test('a pack refusal counts also when the person’s name changed meanwhile', async () => {
  const { signIn, packs, session, server, day, store } = app();
  await signIn();
  packs.watch(ONE);
  await rest();
  const late = Promise.withResolvers<Reply>();
  server.reply = () => late.promise;
  const waiting = packs.reload(ONE);
  await rest();
  server.reply = () => 'offline';
  const binding = session.binding();
  if (!binding) throw new Error('Nobody is signed in.');
  session.checked(binding, { ...meOf(ANNA), name: 'Anna Neumann' });
  await rest();
  late.resolve('forbidden');
  await waiting;
  await rest();
  expect(packs.state(ONE).pack).toBeNull();
  expect(day.refusedFor(ONE)).toBeDefined();
  expect(await store.read(anna, ONE)).toBeNull();
});

describe('a visit opened while the person’s new name reloads the day', () => {
  test('shows the kept pack without signal', async () => {
    const { signIn, packs, session, server, dayStore } = app();
    await signIn();
    const late = Promise.withResolvers<void>();
    const { read } = dayStore;
    dayStore.read = async (...args) => {
      await late.promise;
      return read(...args);
    };
    server.day = () => 'offline';
    server.reply = () => 'offline';
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    session.checked(binding, { ...meOf(ANNA), name: 'Anna Neumann' });
    packs.watch(ONE);
    await rest();
    late.resolve();
    await rest();
    expect(packs.state(ONE).pack).not.toBeNull();
  });

  test('says that it is offline when the phone kept only the day before', async () => {
    const { signIn, packs, session, server, dayStore, day } = app();
    server.day = () => dayWith([TWO], '1');
    await signIn();
    dayStore.save = () => Promise.reject(new Error('disk full'));
    server.day = () => dayWith([ONE, TWO], '2');
    await day.reload();
    packs.watch(ONE);
    await rest();
    server.day = () => 'offline';
    server.reply = () => 'offline';
    const binding = session.binding();
    if (!binding) throw new Error('Nobody is signed in.');
    session.checked(binding, { ...meOf(ANNA), name: 'Anna Neumann' });
    await rest();
    expect(packs.state(ONE).loading).toBe(false);
  });
});

test('after a document refusal the job itself decides', async () => {
  const { signIn, packs, session, server, request, day, store } = app();
  await signIn();
  const close = packs.watch(ONE);
  await rest();
  const late = Promise.withResolvers<Reply>();
  server.reply = () => late.promise;
  const open = createDocumentOpener({ session, packs, request, openAddress: async () => undefined });
  const waiting = open(ONE, 'plan', () => true);
  close();
  server.reply = (jobId) => packOf(jobId);
  packs.watch(ONE);
  await rest();
  late.resolve('forbidden');
  await waiting;
  await rest();
  expect(packs.state(ONE).pack).not.toBeNull();
  expect(day.refusedFor(ONE)).toBeUndefined();
  expect(await store.read(anna, ONE)).not.toBeNull();
});

test('a late document refusal cannot revoke a replacement pack', async () => {
  const { signIn, packs, session, server, request } = app();
  await signIn();
  packs.watch(ONE);
  await rest();
  const late = Promise.withResolvers<Reply>();
  server.reply = () => late.promise;
  const open = createDocumentOpener({ session, packs, request, openAddress: async () => undefined });
  const waiting = open(ONE, 'plan', () => true);
  await packs.refuse(ONE);
  server.reply = () => packOf(ONE);
  await packs.reload(ONE);
  const access = packs.documentAccess(ONE);
  expect(access).toBeDefined();
  late.resolve('forbidden');
  expect(await waiting).toBe('gone');
  expect(packs.documentAccess(ONE)).toBe(access);
});

test('a stored pack that expires during the read never reaches a subscriber', async () => {
  const { signIn, packs, store, server } = app();
  await signIn();
  server.reply = () => 'offline';
  const read = store.read;
  store.read = async (...args) => {
    const pack = await read(...args);
    jest.setSystemTime(MIDNIGHT);
    return pack;
  };
  const shown: FieldWorkPack[] = [];
  packs.subscribe(() => {
    const { pack } = packs.state(ONE);
    if (pack) shown.push(pack);
  });
  packs.watch(ONE);
  await rest();
  expect(shown).toEqual([]);
  expect(packs.documentAccess(ONE)).toBeUndefined();
});

test('a pack that expires during reconciliation leaves a failed load without document access', async () => {
  const { signIn, packs, store } = app();
  await signIn();
  const save = store.save;
  store.save = async (...args) => {
    const saved = await save(...args);
    jest.setSystemTime(MIDNIGHT);
    return saved;
  };
  store.read = async () => null;
  packs.watch(ONE);
  await rest();
  expect(packs.state(ONE)).toMatchObject({ pack: null, loading: false, noAnswer: 'failed' });
  expect(packs.documentAccess(ONE)).toBeUndefined();
});

test('a refusal cancels an earlier background pack without cancelling the next access check', async () => {
  const { server, day, packs, store, signIn } = app();
  const waiting = Promise.withResolvers<FieldWorkPack>();
  server.reply = (id, owner) => (id === ONE ? waiting.promise : packOf(id, owner));
  await signIn();
  expect(server.asked).toContain(ONE);
  await day.refuseJob(ONE);
  waiting.resolve(packOf(ONE));
  await rest();
  expect(day.refusedFor(ONE)).toBeDefined();
  expect(await store.read(anna, ONE)).toBeNull();
  await packs.reload(ONE);
  await rest();
  expect(day.refusedFor(ONE)).toBeUndefined();
});

test('completing an older redaction never deletes a renewed offline pack', async () => {
  const { day, packs, store, signIn } = app();
  await signIn();
  const done = Promise.withResolvers<void>();
  const refuse = day.refuseJob;
  day.refuseJob = async (...args) => {
    await refuse(...args);
    await done.promise;
  };
  const lost = packs.refuse(ONE);
  await rest();
  await packs.reload(ONE);
  await rest();
  done.resolve();
  await lost;
  expect(day.refusedFor(ONE)).toBeUndefined();
  expect((await store.read(anna, ONE))?.job.id).toBe(ONE);
});
