import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { IDBDatabase, IDBObjectStore, IDBTransaction } from 'fake-indexeddb';
import { installMemoryLocalStorage } from '@/lib/testing/fixtures/memory-local-storage';
import { installFakeIndexedDB } from '@/lib/testing/fixtures/fake-indexed-db';

import {
  MORNING,
  answer,
  databaseNames,
  holder,
  letQueuedWorkRun,
  snapshot,
} from '@/lib/testing/fixtures/today-device';
import { claimToday, refreshTodayOnDevice } from './today-sync';
import { readTodayOnDevice, saveTodayOnDevice } from './today-store';
import { TODAY_DATABASE, clearTodayOnDevice } from './today-wipe';

// A sign-out that lands while a refresh of the today snapshot runs (decision record 0010, "Device
// data"): each case forces where it lands through patched IndexedDB calls, never by timing.

installFakeIndexedDB();
installMemoryLocalStorage();

/**
 * A sign-out started from inside a patched IndexedDB call. It starts once: marked before the wipe
 * runs, so a wipe that reaches a patched call again never starts a second one.
 */
function signOutTrigger() {
  let started = false;
  let signedOut: Promise<void> = Promise.resolve();
  return {
    start(): void {
      if (started) return;
      started = true;
      signedOut = clearTodayOnDevice();
    },
    started: (): boolean => started,
    done: (): Promise<void> => signedOut,
  };
}

/** Where a sign-out lands around one IndexedDB call: before it, right after it, or when its request or transaction completes. */
const SIGN_OUT_MOMENTS = ['before', 'after', 'completed'] as const;
type SignOutMoment = (typeof SIGN_OUT_MOMENTS)[number];
/** The `call`-th IndexedDB call of a refresh, counted from 1, and the moment around it. */
type SignOutPoint = { call: number; moment: SignOutMoment };

/**
 * Tells `at` of every moment around each IndexedDB call the today store makes: opening the
 * database, a transaction, and a record's get, put or delete. Returns the restore, which answers
 * how many calls there were.
 */
function patchIndexedDbCalls(at: (call: number, moment: SignOutMoment) => void): () => number {
  let calls = 0;
  const around = <T extends IDBRequest | IDBTransaction>(make: () => T): T => {
    calls += 1;
    const call = calls;
    at(call, 'before');
    const made = make();
    at(call, 'after');
    made.addEventListener(made instanceof IDBTransaction ? 'complete' : 'success', () =>
      at(call, 'completed'),
    );
    return made;
  };
  const realOpen = indexedDB.open.bind(indexedDB);
  const realTransaction = IDBDatabase.prototype.transaction;
  const realGet = IDBObjectStore.prototype.get;
  const realPut = IDBObjectStore.prototype.put;
  const realDelete = IDBObjectStore.prototype.delete;
  indexedDB.open = (name: string, version?: number) => around(() => realOpen(name, version));
  IDBDatabase.prototype.transaction = function transaction(
    this: IDBDatabase,
    storeNames: string | string[],
    mode?: IDBTransactionMode,
  ) {
    return around(() => realTransaction.call(this, storeNames, mode));
  };
  IDBObjectStore.prototype.get = function get(this: IDBObjectStore, query: IDBValidKey | IDBKeyRange) {
    return around(() => realGet.call(this, query));
  };
  IDBObjectStore.prototype.put = function put(this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
    return around(() => realPut.call(this, value, key));
  };
  IDBObjectStore.prototype.delete = function remove(this: IDBObjectStore, query: IDBValidKey | IDBKeyRange) {
    return around(() => realDelete.call(this, query));
  };
  return () => {
    indexedDB.open = realOpen;
    IDBDatabase.prototype.transaction = realTransaction;
    IDBObjectStore.prototype.get = realGet;
    IDBObjectStore.prototype.put = realPut;
    IDBObjectStore.prototype.delete = realDelete;
    return calls;
  };
}

/** The keys of every record in the today database, read without the store's own checks. */
async function storedRecordKeys(): Promise<IDBValidKey[]> {
  if (!(await databaseNames()).includes(TODAY_DATABASE)) return [];
  const opened = indexedDB.open(TODAY_DATABASE);
  const database = await new Promise<IDBDatabase>((resolve) => {
    opened.onsuccess = () => resolve(opened.result);
  });
  try {
    if (!database.objectStoreNames.contains('today')) return [];
    const keys = database.transaction('today', 'readonly').objectStore('today').getAllKeys();
    return await new Promise((resolve) => {
      keys.onsuccess = () => resolve(keys.result);
    });
  } finally {
    database.close();
  }
}

// A start page claimed the device for this person and organization (keepTodayFresh).
beforeEach(() => {
  claimToday(holder);
});

afterEach(async () => {
  await clearTodayOnDevice();
  localStorage.clear();
});

describe('a sign-out during a refresh of the today snapshot', () => {
  test("a sign-out while the refresh removes another person's day ends the refresh: nothing is saved", async () => {
    const otherPerson = { ...holder, userId: '9a000000-0000-4000-8000-000000000002' };
    await saveTodayOnDevice(snapshot(otherPerson), MORNING);
    const realDelete = IDBObjectStore.prototype.delete;
    const signOut = signOutTrigger();
    // The refresh removes the other day with a record delete; the sign-out's wipe lands right as it is queued.
    IDBObjectStore.prototype.delete = function remove(
      this: IDBObjectStore,
      query: IDBValidKey | IDBKeyRange,
    ) {
      const request = realDelete.call(this, query);
      signOut.start();
      return request;
    };
    let outcome: string;
    try {
      const { send } = answer(Response.json(snapshot()));
      outcome = await refreshTodayOnDevice(holder, { fetch: send, now: () => MORNING });
    } finally {
      IDBObjectStore.prototype.delete = realDelete;
    }
    expect(signOut.started()).toBe(true);
    await signOut.done();
    expect(outcome).toBe('superseded');
    expect(await readTodayOnDevice(MORNING)).toBeNull();
  });

  test('after sign-out no day of another person remains on the device, wherever the sign-out lands in a refresh', async () => {
    const otherPerson = { ...holder, userId: '9a000000-0000-4000-8000-000000000002' };
    // Each start: the device holds another person's day (the refresh removes it, then saves its own),
    // or this person's day (the server confirms it with a 304, and the refresh renews it).
    const starts = [
      {
        name: "another person's day, then a new day",
        stored: snapshot(otherPerson),
        response: () => Response.json(snapshot()),
        undisturbed: 'saved',
      },
      {
        name: 'own day, confirmed',
        stored: snapshot(),
        response: () => new Response(null, { status: 304 }),
        undisturbed: 'confirmed',
      },
    ];
    const refreshCalls = async (start: (typeof starts)[number], at: SignOutPoint | null) => {
      claimToday(holder);
      await saveTodayOnDevice(start.stored, MORNING);
      const signOut = signOutTrigger();
      const { send } = answer(start.response());
      const restore = patchIndexedDbCalls((call, moment) => {
        if (at && call === at.call && moment === at.moment) signOut.start();
      });
      let outcome: string;
      let calls: number;
      try {
        outcome = await refreshTodayOnDevice(holder, { fetch: send, now: () => MORNING });
      } finally {
        calls = restore();
      }
      await signOut.done();
      await letQueuedWorkRun();
      return { outcome, calls, signedOut: signOut.started() };
    };
    for (const start of starts) {
      // An undisturbed refresh writes a day, and names every IndexedDB call it makes.
      const { outcome, calls } = await refreshCalls(start, null);
      expect(outcome, start.name).toBe(start.undisturbed);
      expect(calls, start.name).toBeGreaterThan(0);
      await clearTodayOnDevice();
      localStorage.clear();
      for (let call = 1; call <= calls; call += 1) {
        for (const moment of SIGN_OUT_MOMENTS) {
          const point = `${start.name}: sign-out ${moment} IndexedDB call ${call}`;
          const { signedOut } = await refreshCalls(start, { call, moment });
          expect(signedOut, point).toBe(true);
          // No record is left, of either person, and no later sign-in on this device sees one.
          expect(await storedRecordKeys(), point).toEqual([]);
          for (const person of [holder, otherPerson]) {
            claimToday(person);
            expect(await readTodayOnDevice(MORNING), point).toBeNull();
          }
          await clearTodayOnDevice();
          localStorage.clear();
        }
      }
    }
  });
});
