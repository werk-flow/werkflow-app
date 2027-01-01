import { storedClockFacts } from '@werkflow/domain/stored-clock-facts';
import {
  DEVICE_CLOCK_WRONG,
  outboxAsNotes,
  outboxIsOnlyNotes,
  outboxWithoutEvents,
} from '@werkflow/domain/time-outbox';
import type { StoredTimeEvent, TimeOutbox } from '@werkflow/domain/time-outbox-record';
import { storedHolderClockSchema, storedTimeEventSchema } from '@werkflow/domain/time-outbox-schema';
import { z } from '@werkflow/contracts/zod';
import type { SeenClock } from '@/outbox/outbox';
import { readRecord, withStop, type TimeStop, type WaitingStops } from '@/outbox/time-stop';
import type { Owner } from '@/store/day-store';
import { inTransaction, type Database, type DeviceStore } from '@/store/device-store';

/** An event this app version cannot read. It stops what was tapped after it (decision 0010, invariant 8). */
type UnreadableEvent = { operationId: string; capturedAt: string; first: boolean };

/** What the phone holds of one person's unsent time in one organization. */
export type KeptTime = {
  outbox: TimeOutbox;
  unreadable: UnreadableEvent[];
  /**
   * Whether this version reads every record of theirs, the clock's too. If not, nothing is sent and no stored
   * row changes, but for a stop the server just answered and the person's own „Erneut senden“ and „Löschen“.
   */
  readable: boolean;
  /** The event that is sent next. None while the phone cannot tell which event the server stopped. */
  next: StoredTimeEvent | undefined;
};

/** How many entries of a person wait, by the organization they belong to. */
export type UnsentCounts = { here: number; elsewhere: number; lostAccess?: number };

// Until the phone knows the person's memberships, no organization counts as lost.
export const hasLostAccess = (organizationId: string, memberships: readonly string[] | undefined): boolean =>
  memberships !== undefined && !memberships.includes(organizationId);

const eventRows = z.array(
  z.object({ operation_id: z.string(), captured_at: z.string(), record: z.string() }),
);
const organizationRows = z.array(z.object({ organization_id: z.string() }));
const DELETE_EVENT = 'DELETE FROM time_events WHERE operation_id = ? AND user_id = ? AND organization_id = ?';
const DELETE_OTHER_CLOCKS = `DELETE FROM time_clocks WHERE (user_id, organization_id) <> (?, ?)
  AND (user_id, organization_id) NOT IN (SELECT user_id, organization_id FROM time_events)`;
const clockRow = z.object({ record: z.string() }).nullable();
const countsByOrganization = z.array(
  z.object({ organization_id: z.string(), waiting: z.number(), latest: z.number() }),
);

/** The person's unsent time events on the phone (decision 0010, "The time outbox"). They are work, not a cache: no wipe names them. */
export function createOutboxStore(device: DeviceStore) {
  const listeners = new Set<() => void>();
  function notify(): void {
    for (const listener of listeners) listener();
  }
  device.onTimeStops(notify);

  async function readRows(
    database: Database,
    { userId, organizationId }: Owner,
    { stops, known }: WaitingStops,
  ): Promise<KeptTime> {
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
      if (event) events.push(withStop(event, stops));
      else unreadable.push({ operationId, capturedAt, first: rows[0]?.operation_id === operationId });
    }
    const kept = clock && readRecord(storedHolderClockSchema, clock.record);
    const readable = unreadable.length === 0 && (clock === null || kept !== null);
    return {
      outbox: { clock: kept, events },
      unreadable,
      readable,
      next: readable && known ? events[0] : undefined,
    };
  }

  /**
   * Writes what a rule made of `held`. Call it inside the transaction that read `held`. Behind a record this
   * version cannot read only new events are stored: whoever reads it later needs the others as they were.
   * `decided`: a stop or the person's own decision, which is never lost. It changes only what this version reads.
   */
  async function write(
    database: Database,
    { userId, organizationId }: Owner,
    { outbox: current, readable }: KeptTime,
    next: TimeOutbox,
    decided = false,
  ): Promise<void> {
    const changes = readable || decided;
    for (const { operationId } of current.events)
      if (changes && !next.events.some((event) => event.operationId === operationId))
        await database.run(DELETE_EVENT, [operationId, userId, organizationId]);
    for (const event of next.events)
      if (!current.events.includes(event))
        await database.run(
          `INSERT INTO time_events (operation_id, user_id, organization_id, captured_at, record) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (operation_id) DO ${changes ? 'UPDATE SET record = excluded.record' : 'NOTHING'}`,
          [event.operationId, userId, organizationId, event.capturedAt, JSON.stringify(event)],
        );
    if (readable && next.clock && next.clock !== current.clock) {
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
    work: (database: Database, held: KeptTime, waiting: WaitingStops) => Promise<void>,
  ): Promise<void> =>
    device
      .useWithTimeStops((database, waiting) =>
        inTransaction(database, async () =>
          work(database, await readRows(database, owner, waiting), waiting),
        ),
      )
      .then(notify);

  /**
   * Changes the outbox of `owner` by one rule of `@werkflow/domain/time-outbox`. The rule gets what the
   * phone holds now, and answers null to leave it. `decided` as in `write`.
   */
  const change = (
    owner: Owner,
    rule: (current: TimeOutbox) => TimeOutbox | null,
    decided = false,
  ): Promise<void> =>
    transact(owner, async (database, held) => {
      const next = rule(held.outbox);
      if (next) await write(database, owner, held, next, decided);
    });

  /**
   * Deletes exactly the events `operationIds` names, at their person's wish, the ones this version cannot
   * read included. What stays goes on from `resume`, the clock the server confirmed, or from what the chain
   * left since that was read; null when unknown. What stays behind a time of a wrong clock is a note and must
   * not go out as a tap (decision 0010, "An unreadable record is settled before the notes"). A first event
   * this version cannot read counts as such a time, unless a stop that waits names another reason. So this
   * fails when notes would leave and an unreadable event stay, which cannot be marked as a note, and when
   * anything but notes would stay while the waiting stops cannot be read.
   */
  const remove = (owner: Owner, operationIds: readonly string[], resume: SeenClock): Promise<void> =>
    transact(owner, async (database, { unreadable }, waiting) => {
      const named = ({ operationId }: { operationId: string }) => operationIds.includes(operationId);
      for (const { operationId } of unreadable.filter(named))
        await database.run(DELETE_EVENT, [operationId, owner.userId, owner.organizationId]);
      const head = unreadable.find((event) => event.first && named(event));
      const stop = waiting.stops.find(({ timeEventId }) => timeEventId === head?.operationId);
      const headMayBeNote = head !== undefined && (!stop || stop.code === DEVICE_CLOCK_WRONG);
      const held = await readRows(database, owner, waiting);
      const notesLeave = headMayBeNote || (outboxIsOnlyNotes(held.outbox) && held.outbox.events.some(named));
      const next = outboxWithoutEvents(
        headMayBeNote ? outboxAsNotes(held.outbox) : held.outbox,
        owner,
        operationIds,
        resume?.state ?? null,
        'deleted',
        resume?.readAt ?? null,
        head && !held.unreadable[0]?.first && held.outbox.events.length > 0,
      );
      const left = next ?? held.outbox;
      const stays = held.unreadable.length + left.events.length > 0;
      if ((stays && !waiting.known && !outboxIsOnlyNotes(left)) || (held.unreadable.length > 0 && notesLeave))
        throw new Error('What stays may be a note.');
      if (next) await write(database, owner, held, next, true);
    });

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };

  return {
    /**
     * What the phone holds of `owner`. Each read deletes every other clock no unsent time stands on: the phone
     * keeps one. No reader gets another's, so a deletion that fails holds nothing up, and the next read repeats it.
     */
    read: (owner: Owner): Promise<KeptTime> =>
      device.useWithTimeStops(async (database, waiting) => {
        await database.run(DELETE_OTHER_CLOCKS, [owner.userId, owner.organizationId]).catch(() => undefined);
        return readRows(database, owner, waiting);
      }),
    change,
    remove,
    /** Keeps a stop that `change` could not store. The event stays stopped, whatever the database takes. */
    keepStop: (stop: TimeStop): Promise<void> => device.rememberTimeStop(stop).then(notify),
    /** Calls `listener` after each change of any person's events. Answers the call that ends it. */
    subscribe,
    /** The last position distinguishes a new tap from one sent while the server checked a switch. */
    count: (
      { userId, organizationId }: Owner,
      memberships?: readonly string[],
    ): Promise<UnsentCounts & { latest: number }> =>
      device.use(async (database) => {
        const rows = countsByOrganization.parse(
          await database.all(
            `SELECT organization_id, COUNT(*) AS waiting, MAX(position) AS latest
             FROM time_events WHERE user_id = ? GROUP BY organization_id`,
            [userId],
          ),
        );
        let here = 0;
        let latest = 0;
        let elsewhere = 0;
        let lostAccess = 0;
        for (const row of rows) {
          if (row.organization_id === organizationId) {
            here = row.waiting;
            latest = row.latest;
          } else if (hasLostAccess(row.organization_id, memberships)) lostAccess += row.waiting;
          else elsewhere += row.waiting;
        }
        return { here, latest, elsewhere, ...(lostAccess ? { lostAccess } : {}) };
      }),
    /** Whether events of `owner`'s person wait for another of their organizations. */
    waitsElsewhere: ({ userId, organizationId }: Owner): Promise<boolean> =>
      device.use(
        async (database) =>
          (await database.first(
            'SELECT 1 FROM time_events WHERE user_id = ? AND organization_id <> ? LIMIT 1',
            [userId, organizationId],
          )) !== null,
      ),
    /**
     * Whether a send cannot help the person's events: the server refused the first one, this version cannot
     * read them, or a stop that waits cannot be read. Asked for one organization, or with null for all of theirs.
     */
    isStopped: (userId: string, organizationId: string | null): Promise<boolean> =>
      device.useWithTimeStops(async (database, stops) => {
        const waiting = organizationRows.parse(
          await database.all('SELECT DISTINCT organization_id FROM time_events WHERE user_id = ?', [userId]),
        );
        for (const { organization_id: id } of waiting) {
          if (id !== (organizationId ?? id)) continue;
          const { readable, outbox } = await readRows(database, { userId, organizationId: id }, stops);
          if (!stops.known || !readable || outbox.events[0]?.verdict) return true;
        }
        return false;
      }),
  };
}

export type OutboxStore = ReturnType<typeof createOutboxStore>;
