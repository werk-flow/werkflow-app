import type { LiveClockState } from '@werkflow/domain/clock-state';
import { storedClockFacts } from '@werkflow/domain/stored-clock-facts';
import { outboxWithoutEvents } from '@werkflow/domain/time-outbox';
import type { StoredTimeEvent, TimeOutbox } from '@werkflow/domain/time-outbox-record';
import { storedHolderClockSchema, storedTimeEventSchema } from '@werkflow/domain/time-outbox-schema';
import { z } from '@werkflow/contracts/zod';
import type { Owner } from '@/store/day-store';
import { inTransaction, type Database, type DeviceStore } from '@/store/device-store';

/** An event this app version cannot read. It stops what was tapped after it (decision 0010, invariant 8). */
type UnreadableEvent = { operationId: string; capturedAt: string };

/** What the phone holds of one person's unsent time in one organization. */
export type KeptTime = {
  outbox: TimeOutbox;
  unreadable: UnreadableEvent[];
  /** The event that is sent next: the first one, unless this version cannot read it. */
  next: StoredTimeEvent | undefined;
};

/** How many events of a person wait, by the organization they belong to. */
export type UnsentCounts = { here: number; elsewhere: number };

const eventRows = z.array(
  z.object({ operation_id: z.string(), captured_at: z.string(), record: z.string() }),
);
const DELETE_EVENT = 'DELETE FROM time_events WHERE operation_id = ? AND user_id = ? AND organization_id = ?';
const clockRow = z.object({ record: z.string() }).nullable();
const countRow = z.object({ here: z.number(), elsewhere: z.number() });

/** The stored text as `schema` reads it, or null: a newer app version may have written it. */
function readRecord<T>(schema: z.ZodType<T>, text: string): T | null {
  try {
    return schema.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null;
  }
}

/** The person's unsent time events on the phone (decision 0010, "The time outbox"). They are work, not a cache: no wipe names them. */
export function createOutboxStore(device: DeviceStore) {
  const listeners = new Set<() => void>();

  async function readRows(database: Database, { userId, organizationId }: Owner): Promise<KeptTime> {
    const owner = [userId, organizationId];
    const rows = eventRows.parse(
      await database.all(
        'SELECT operation_id, captured_at, record FROM time_events WHERE user_id = ? AND organization_id = ? ORDER BY position',
        owner,
      ),
    );
    const clock = clockRow.parse(
      await database.first('SELECT record FROM time_clocks WHERE user_id = ? AND organization_id = ?', owner),
    );
    const events: StoredTimeEvent[] = [];
    const unreadable: UnreadableEvent[] = [];
    let next: StoredTimeEvent | undefined;
    for (const { operation_id: operationId, captured_at: capturedAt, record } of rows) {
      const event = readRecord(storedTimeEventSchema, record);
      if (!event) unreadable.push({ operationId, capturedAt });
      else {
        if (events.length === 0 && unreadable.length === 0) next = event;
        events.push(event);
      }
    }
    return {
      // A clock this version cannot read is an unknown one: the events themselves name what they expect.
      outbox: { clock: clock && readRecord(storedHolderClockSchema, clock.record), events },
      unreadable,
      next,
    };
  }

  /** Writes what a rule made of `current`. Call it inside the transaction that read `current`. */
  async function write(
    database: Database,
    { userId, organizationId }: Owner,
    current: TimeOutbox,
    next: TimeOutbox,
  ): Promise<void> {
    for (const { operationId } of current.events)
      if (!next.events.some((event) => event.operationId === operationId))
        await database.run(DELETE_EVENT, [operationId, userId, organizationId]);
    for (const event of next.events)
      if (!current.events.includes(event))
        await database.run(
          `INSERT INTO time_events (operation_id, user_id, organization_id, captured_at, record) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (operation_id) DO UPDATE SET record = excluded.record`,
          [event.operationId, userId, organizationId, event.capturedAt, JSON.stringify(event)],
        );
    if (next.clock && next.clock !== current.clock) {
      const record = { ...next.clock, base: next.clock.base && storedClockFacts(next.clock.base) };
      await database.run(
        'INSERT OR REPLACE INTO time_clocks (user_id, organization_id, record) VALUES (?, ?, ?)',
        [userId, organizationId, JSON.stringify(record)],
      );
    }
  }

  /** One change of what the phone holds of `owner`, all of it or nothing. */
  const transact = (
    owner: Owner,
    work: (database: Database, held: KeptTime) => Promise<void>,
  ): Promise<void> =>
    device
      .use((database) => inTransaction(database, async () => work(database, await readRows(database, owner))))
      .then(() => {
        for (const listener of listeners) listener();
      });

  /**
   * Changes the outbox of `owner` by one rule of `@werkflow/domain/time-outbox`. The rule gets what the
   * phone holds now, and answers null to leave it.
   */
  const change = (owner: Owner, rule: (current: TimeOutbox) => TimeOutbox | null): Promise<void> =>
    transact(owner, async (database, { outbox: current }) => {
      const next = rule(current);
      if (next) await write(database, owner, current, next);
    });

  /**
   * Deletes exactly the events `operationIds` names, at their person's wish, the ones this version cannot
   * read included. What stays goes on from `resume`, the clock the server confirmed; null when unknown.
   */
  const remove = (
    owner: Owner,
    operationIds: readonly string[],
    resume: LiveClockState | null,
  ): Promise<void> =>
    transact(owner, async (database, { outbox: current, unreadable }) => {
      for (const { operationId } of unreadable)
        if (operationIds.includes(operationId))
          await database.run(DELETE_EVENT, [operationId, owner.userId, owner.organizationId]);
      const next = outboxWithoutEvents(current, owner, operationIds, resume, 'deleted');
      if (next) await write(database, owner, current, next);
    });

  return {
    read: (owner: Owner): Promise<KeptTime> => device.use((database) => readRows(database, owner)),
    change,
    remove,
    /** Calls `listener` after each change of any person's events. Answers the call that ends it. */
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    count: ({ userId, organizationId }: Owner): Promise<UnsentCounts> =>
      device.use(async (database) =>
        countRow.parse(
          await database.first(
            `SELECT COUNT(*) FILTER (WHERE organization_id = ?) AS here,
                    COUNT(*) FILTER (WHERE organization_id <> ?) AS elsewhere
             FROM time_events WHERE user_id = ?`,
            [organizationId, organizationId, userId],
          ),
        ),
      ),
    /** Whether anybody's events wait on this phone. */
    holdsAny: (): Promise<boolean> =>
      device.use(async (database) => (await database.first('SELECT 1 FROM time_events LIMIT 1')) !== null),
  };
}

export type OutboxStore = ReturnType<typeof createOutboxStore>;
