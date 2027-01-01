'use client';

import { DEVICE_CLOCK_WRONG } from '@werkflow/domain/time-outbox';
import { storedClockFacts } from '@werkflow/domain/stored-clock-facts';
import { storedHolderClockSchema, storedTimeEventSchema } from '@werkflow/domain/time-outbox-schema';
import {
  todayHolderKey,
  type OutboxHolder,
  type StoredClock,
  type StoredTimeEvent,
  type TimeOutbox,
} from '@werkflow/domain/time-outbox-record';
import { z } from '@/lib/zod';
import { readTimeStops } from './time-stop';

// For the components only: it goes once the UI overhaul is on `main` (werk-flow/werkflow-planning#692).
export type { OutboxHolder } from '@werkflow/domain/time-outbox-record';

// The web half of the time outbox on a phone (decision record 0010, "Device
// data"): the clock events a person captured without signal, in their order,
// and the clock they stand on. It is the person's work, not a cache, so it
// sits in a database of its own that no wipe deletes: an event leaves only
// with the server's answer or the person's own decision. Every change is one
// transaction over both stores. A native client replaces this module and
// keeps the rules of @werkflow/domain/time-outbox.

/** The IndexedDB database of unsent time events. The static wipe (today-wipe.ts) never names it. */
const TIME_OUTBOX_DATABASE = 'werkflow-time-outbox';

const EVENTS = 'events';
const CLOCKS = 'clocks';

type OutboxContents = {
  clocks: StoredClock[];
  events: StoredTimeEvent[];
  /** Records this version cannot read that surely belong to someone else; they still count as held. */
  othersUnreadable: number;
};

/** Whose records a reader answers for: an unreadable record that could be theirs fails it closed. */
type Reader = (record: unknown) => boolean;

/** Every record could matter: a reader that knows no person, such as the offline page. */
const EVERYONE: Reader = () => true;

/** The field `name` of a stored record, when it is a string. */
function field(record: unknown, name: string): string | null {
  if (typeof record !== 'object' || record === null || !(name in record)) return null;
  const value: unknown = Reflect.get(record, name);
  return typeof value === 'string' ? value : null;
}

/** A reader for one person: an unreadable record of another person is theirs to settle. */
function readerFor(userId: string): Reader {
  return (record) => {
    const owner = field(record, 'userId');
    return owner === null || owner === userId;
  };
}

function openOutbox(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(TIME_OUTBOX_DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(EVENTS, { keyPath: 'operationId' });
      request.result.createObjectStore(CLOCKS, { keyPath: 'holder' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The time outbox did not open'));
  });
}

/**
 * Everything the outbox holds, read inside `transaction`, then handed to `handle` while the
 * transaction is still active, so `handle` may queue its writes in it. A record this version cannot
 * read that could belong to `concerns` aborts the transaction: an unsent time event is never skipped
 * or deleted unread. Another person's unreadable record stays, unread and untouched.
 */
function withContents(
  transaction: IDBTransaction,
  concerns: Reader,
  handle: (contents: OutboxContents) => void,
): void {
  const events = transaction.objectStore(EVENTS).getAll();
  const clocks = transaction.objectStore(CLOCKS).getAll();
  clocks.onsuccess = () => {
    const contents: OutboxContents = { clocks: [], events: [], othersUnreadable: 0 };
    for (const record of z.array(z.unknown()).parse(events.result)) {
      const event = storedTimeEventSchema.safeParse(record);
      if (event.success) contents.events.push(event.data);
      else if (concerns(record)) return transaction.abort();
      else contents.othersUnreadable += 1;
    }
    for (const record of z.array(z.unknown()).parse(clocks.result)) {
      const clock = storedHolderClockSchema.safeParse(record);
      if (clock.success) contents.clocks.push(clock.data);
      else if (concerns(record)) return transaction.abort();
    }
    contents.events.sort((left, right) => left.sequence - right.sequence);
    try {
      handle(contents);
    } catch {
      // A refused localStorage read or a synchronous write failure must abort the whole change.
      transaction.abort();
    }
  };
}

/** Runs one transaction over both stores and closes the connection. Rejects when it aborts or the store fails. */
async function transact<Result>(
  mode: IDBTransactionMode,
  concerns: Reader,
  run: (contents: OutboxContents, transaction: IDBTransaction) => Result,
): Promise<Result> {
  const database = await openOutbox();
  try {
    return await new Promise<Result>((resolve, reject) => {
      const transaction = database.transaction([EVENTS, CLOCKS], mode);
      let result: { value: Result } | null = null;
      transaction.oncomplete = () => {
        if (result) resolve(result.value);
        else reject(new Error('The time outbox answered nothing'));
      };
      transaction.onabort = () => reject(transaction.error ?? new Error('The time outbox could not be read'));
      withContents(transaction, concerns, (contents) => {
        result = { value: run(contents, transaction) };
      });
    });
  } finally {
    database.close();
  }
}

const stopSchema = storedTimeEventSchema.shape.verdict.unwrap().extend({
  userId: storedTimeEventSchema.shape.userId,
  organizationId: storedTimeEventSchema.shape.organizationId,
});

function verdictFor(holder: OutboxHolder, value: string): StoredTimeEvent['verdict'] {
  try {
    const { userId, organizationId, outcome, code } = stopSchema.parse(JSON.parse(value));
    return userId === holder.userId && organizationId === holder.organizationId ? { outcome, code } : null;
  } catch {
    // The operation has a stop we cannot read. Nothing may use its time.
    return { outcome: 'conflict', code: DEVICE_CLOCK_WRONG };
  }
}

/** Whether a stop outside IndexedDB already names a wrong clock. No later answer may replace it. */
export function stoppedForWrongClock(holder: OutboxHolder, operationId: string): boolean {
  try {
    return readTimeStops(operationId).some(
      ({ value }) => verdictFor(holder, value)?.code === DEVICE_CLOCK_WRONG,
    );
  } catch {
    // No stop can be read, so the answer at hand is the only one to keep.
    return false;
  }
}

function withTimeStops(stored: StoredTimeEvent[], afterCommit?: (() => void)[]): StoredTimeEvent[] {
  return stored.map((event) => {
    const verdicts = readTimeStops(event.operationId).flatMap(({ value, clear }) => {
      const verdict = verdictFor(event, value);
      if (verdict) afterCommit?.push(clear);
      return verdict ?? [];
    });
    // Two tabs can hold different answers. Once one names a wrong clock, nothing may use the time.
    const verdict = verdicts.find(({ code }) => code === DEVICE_CLOCK_WRONG) ?? verdicts[0];
    return event.verdict || !verdict ? event : { ...event, verdict };
  });
}

function outboxOf(contents: OutboxContents, holder: OutboxHolder, afterCommit?: (() => void)[]): TimeOutbox {
  const stored = contents.events.filter(
    (event) => event.userId === holder.userId && event.organizationId === holder.organizationId,
  );
  return {
    clock: contents.clocks.find((clock) => clock.holder === todayHolderKey(holder)) ?? null,
    events: withTimeStops(stored, afterCommit),
  };
}

/** The holder's unsent events and clock. Throws when the device storage fails or holds an unreadable record. */
export async function readTimeOutbox(holder: OutboxHolder): Promise<TimeOutbox> {
  return (await readTimeOutboxState(holder)).outbox;
}

/** Read the same result a change returns, even when the device cannot commit a write. */
export function readTimeOutboxState(holder: OutboxHolder): ReturnType<typeof changeTimeOutbox> {
  return transact('readonly', readerFor(holder.userId), (contents) => ({
    outbox: outboxOf(contents, holder),
    deviceHoldsEvents: contents.events.length + contents.othersUnreadable > 0,
  }));
}

/**
 * Changes the holder's outbox in one transaction: `change` gets what the device holds now and
 * answers what it holds next, or null to leave it. Events and the clock change together or not at
 * all, and another tab's change is never overwritten by a stale read. Answers the outbox after the
 * change and whether any person's event is left on the device.
 */
export async function changeTimeOutbox(
  holder: OutboxHolder,
  change: (current: TimeOutbox) => TimeOutbox | null,
): Promise<{ outbox: TimeOutbox; deviceHoldsEvents: boolean }> {
  const afterCommit: (() => void)[] = [];
  const result = await transact('readwrite', readerFor(holder.userId), (contents, transaction) => {
    const current = outboxOf(contents, holder, afterCommit);
    const next = change(current) ?? current;
    const events = transaction.objectStore(EVENTS);
    const kept = new Set(next.events.map((event) => event.operationId));
    for (const event of current.events) if (!kept.has(event.operationId)) events.delete(event.operationId);
    for (const event of next.events) if (!contents.events.includes(event)) events.put(event);
    const clocks = transaction.objectStore(CLOCKS);
    if (next.clock && next.clock !== current.clock)
      clocks.put({ ...next.clock, base: next.clock.base && storedClockFacts(next.clock.base) });
    if (!next.clock && current.clock) clocks.delete(current.clock.holder);
    const others = contents.events.length - current.events.length + contents.othersUnreadable;
    return { outbox: next, deviceHoldsEvents: others + next.events.length > 0 };
  });
  for (const clear of afterCommit) clear();
  return result;
}

/**
 * Every person's events and clocks on the device, for a reader that knows no session, such as the
 * offline page. With `userId`, an unreadable record of another person does not fail the read.
 */
export function readWholeTimeOutbox(
  userId?: string,
): Promise<{ clocks: StoredClock[]; events: StoredTimeEvent[]; othersUnreadable: number }> {
  return transact('readonly', userId ? readerFor(userId) : EVERYONE, (contents) => ({
    ...contents,
    events: withTimeStops(contents.events),
  }));
}
