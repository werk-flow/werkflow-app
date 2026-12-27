import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import type { FieldSyncToday } from '@werkflow/contracts/today';
import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { CLOCKED_OUT, WORKING } from '@werkflow/domain/fixtures/clock-state';
import { NOTHING_SHOWN } from '@werkflow/domain/shown-clock-rule';
import type { createFieldSyncClient } from '../api/field-sync-client';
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
} from '../session/fixtures';
import { createSession } from '../session/session';
import { createSessionStore } from '../session/session-store';
import { createDay } from './day';
import { createDocumentOpener } from './documents';
import { clearingDay, createDayStore } from './day-store';
import { createDeviceStore } from './device-store';
import { memoryDatabase, packOf, todayOf } from './fixtures';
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

/** The app on `phone`, whose server has `day` and answers a job with `reply`. A second one is a restart. */
function app(phone = { database: memoryDatabase(), vault: memoryVault().vault }) {
  const server: {
    day: (owner: typeof anna) => FieldSyncToday | 'offline';
    reply: (jobId: string, owner: typeof anna) => Reply | Promise<Reply>;
    asked: string[];
  } = {
    day: (owner) => dayWith([ONE, TWO], '1', owner),
    reply: (jobId, owner) => packOf(jobId, owner),
    asked: [],
  };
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
  const request: Request = async (binding, { path }, schema) => {
    const owner = { userId: binding.userId, organizationId: binding.organizationId ?? '' };
    const jobId = path.split('/jobs/')[1];
    if (jobId) server.asked.push(jobId);
    const reply = await (jobId ? server.reply(jobId, owner) : server.day(owner));
    if (!session.isLive(binding)) return { kind: 'ended' };
    if (reply === 'forbidden') {
      // As the client does it: a refusal lets the app ask who the person still is.
      session.checked(binding, meOf(binding.userId, owner.organizationId));
      return { kind: 'refused', status: 403, verdict: { outcome: 'rejected', code: 'forbidden' } };
    }
    return typeof reply === 'string' ? { kind: reply } : { kind: 'ok', value: schema.parse(reply) };
  };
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
  const kept = (): unknown[] =>
    phone.database.phone.file?.sqlite
      .query('SELECT job_id FROM work_packs ORDER BY job_id')
      .values()
      .flat() ?? [];
  return { phone, server, store, session, day, clock, packs, checked, signIn, kept };
}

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
  const runOn = async (jobId: string | null, change: Partial<ShownClock['shown']> = {}) => {
    shown = showing({ state: jobId ? { ...WORKING, activeJobId: jobId } : CLOCKED_OUT, ...change });
    for (const listener of listeners) listener();
    await rest();
  };
  return { ...part, runOn };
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
    const waiting = open(ONE, 'plan');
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
