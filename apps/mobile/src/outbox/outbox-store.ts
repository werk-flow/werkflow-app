import { storedClockFacts } from '@werkflow/domain/stored-clock-facts';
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
  /** Whether this version reads every record of theirs, the clock's too. If not, nothing is sent and no stored row changes. */
  readable: boolean;
  /** The event that is sent next. */
  next: StoredTimeEvent | undefined;
};

/** How many events of a person wait, by the organization they belong to. */
export type UnsentCounts = { here: number; elsewhere: number };

const eventRows = z.array(
  z.object({ operation_id: z.string(), captured_at: z.string(), record: z.string() }),
);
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
    for (const { operation_id: operationId, captured_at: capturedAt, record } of rows) {
      const event = readRecord(storedTimeEventSchema, record);
      if (event) events.push(event);
      else unreadable.push({ operationId, capturedAt });
    }
    const kept = clock && readRecord(storedHolderClockSchema, clock.record);
    const readable = unreadable.length === 0 && (clock === null || kept !== null);
    return {
      outbox: { clock: kept, events },
      unreadable,
      readable,
      next: readable ? events[0] : undefined,
    };
  }

  /**
   * Changes the outbox of `owner` by one rule of `@werkflow/domain/time-outbox`, all of it or nothing.
   * The rule gets what the phone holds now, and answers null to leave it. Behind a record this version
   * cannot read only new events are stored: whoever reads it later needs the others as they were.
   */
  const change = (owner: Owner, rule: (current: TimeOutbox) => TimeOutbox | null): Promise<void> =>
    device.use((database) =>
      inTransaction(database, async () => {
        const { outbox: current, readable } = await readRows(database, owner);
        const next = rule(current);
        if (!next) return;
        const { userId, organizationId } = owner;
        for (const { operationId } of current.events)
          if (readable && !next.events.some((event) => event.operationId === operationId))
            await database.run(
              'DELETE FROM time_events WHERE operation_id = ? AND user_id = ? AND organization_id = ?',
              [operationId, userId, organizationId],
            );
        for (const event of next.events)
          if (!current.events.includes(event))
            await database.run(
              `INSERT INTO time_events (operation_id, user_id, organization_id, captured_at, record) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT (operation_id) DO ${readable ? 'UPDATE SET record = excluded.record' : 'NOTHING'}`,
              [event.operationId, userId, organizationId, event.capturedAt, JSON.stringify(event)],
            );
        if (readable && next.clock && next.clock !== current.clock) {
          const record = { ...next.clock, base: next.clock.base && storedClockFacts(next.clock.base) };
          await database.run(
            'INSERT OR REPLACE INTO time_clocks (user_id, organization_id, record) VALUES (?, ?, ?)',
            [userId, organizationId, JSON.stringify(record)],
          );
        }
      }),
    );

  return {
    read: (owner: Owner): Promise<KeptTime> => device.use((database) => readRows(database, owner)),
    change,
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
