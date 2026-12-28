import type { FieldSyncToday } from '@werkflow/contracts/today';
import { z } from '@werkflow/contracts/zod';
import { inTime, STORE_WAIT_MS } from '@/outbox/in-time';
import type { SessionStore } from '@/session/session-store';
import { storedDaySchema } from '@/store/day-schema';
import { inTransaction, type Database, type DeviceStore } from '@/store/device-store';

/** Whose rows a reader gets. There is no way to ask for anybody's. */
export type Owner = { readonly userId: string; readonly organizationId: string };

/** A day, and when the server last confirmed it by the phone's clock; null while nobody knows. */
export type KeptDay = {
  readonly day: FieldSyncToday;
  readonly confirmedAt: string | null;
};

const refusedRows = z.array(z.object({ job_id: z.string() }));

/** The clock can lose access before the first day arrives. Only the IDs need to survive that case. */
async function readRefusals(database: Database, { userId, organizationId }: Owner): Promise<string[]> {
  const rows = await database.all(
    `SELECT value AS job_id FROM day_snapshots, json_each(snapshot, '$.refusedJobs')
     WHERE user_id = ? AND organization_id = ? AND valid_until > ?`,
    [userId, organizationId, Date.now()],
  );
  return refusedRows.parse(rows).map((row) => row.job_id);
}

type DaySnapshot = KeptDay | { until: number };

async function writeDay(
  database: Database,
  owner: Owner,
  snapshot: DaySnapshot,
  refusedJobs: readonly string[],
) {
  // An earlier redaction may have failed. No day write may leave a refused pack readable.
  if (refusedJobs.length)
    await database.run(
      `UPDATE work_packs SET valid_until = 0, pack = 'null'
       WHERE user_id = ? AND organization_id = ? AND job_id IN (SELECT value FROM json_each(?))`,
      [owner.userId, owner.organizationId, JSON.stringify(refusedJobs)],
    );
  const kept = 'day' in snapshot ? snapshot : null;
  const until = 'until' in snapshot ? snapshot.until : Date.parse(snapshot.day.validUntil);
  return database.run(
    'INSERT OR REPLACE INTO day_snapshots (user_id, organization_id, valid_until, snapshot) VALUES (?, ?, ?, ?)',
    [
      owner.userId,
      owner.organizationId,
      until,
      JSON.stringify({ ...kept?.day, confirmedAt: kept?.confirmedAt, refusedJobs }),
    ],
  );
}

const rowSchema = z.object({ snapshot: z.string() });

async function readDay(database: Database, { userId, organizationId }: Owner): Promise<KeptDay | null> {
  const row = await database.first(
    'SELECT snapshot FROM day_snapshots WHERE user_id = ? AND organization_id = ? AND valid_until > ?',
    [userId, organizationId, Date.now()],
  );
  if (row === null) return null;
  // A day in the shape of another app version is none. The server's next answer replaces it.
  const stored = storedDaySchema.safeParse(JSON.parse(rowSchema.parse(row).snapshot)).data;
  if (!stored) return null;
  const { confirmedAt, ...day } = stored;
  return { day, confirmedAt };
}

/** The day the phone keeps for work without signal (decision 0010, "Device data"). */
export function createDayStore(device: DeviceStore) {
  /**
   * Keeps `day` in place of every other one: a phone holds the day of one person. Call it only while that
   * person's session lives. The wipe at its end then waits behind this write and takes the day along.
   */
  const save = (kept: KeptDay, refusedJobs: readonly string[] = []): Promise<void> =>
    device.use((database) =>
      inTransaction(database, async () => {
        await database.exec('DELETE FROM day_snapshots');
        await writeDay(database, kept.day, kept, refusedJobs);
      }),
    );

  /**
   * The stored day of `owner`, or null. A day that ended or belongs to anybody else is deleted unread. So
   * the first read after a change of organization wipes the old one's day, and each later read repeats
   * what failed.
   */
  const read = (owner: Owner): Promise<KeptDay | null> =>
    device.use(async (database) => {
      await database.run(
        'DELETE FROM day_snapshots WHERE valid_until <= ? OR user_id <> ? OR organization_id <> ?',
        [Date.now(), owner.userId, owner.organizationId],
      );
      return readDay(database, owner);
    });

  /** Deletes what the phone keeps only to show it: every stored day, work pack and recent article, and each clock no unsent time stands on. */
  const wipe = (): Promise<void> =>
    device.wipe((database) =>
      inTransaction(database, async () => {
        await database.exec('DELETE FROM day_snapshots');
        await database.exec('DELETE FROM work_packs');
        await database.exec("DELETE FROM material_bookings WHERE state = 'recorded'");
        await database.exec("DELETE FROM visit_outcomes WHERE state = 'recorded'");
        await database.exec('DELETE FROM material_recent');
        await database.exec(
          'DELETE FROM time_clocks WHERE (user_id, organization_id) NOT IN (SELECT user_id, organization_id FROM time_events)',
        );
      }),
    );

  /** Redact both sources before attempting physical deletion. Failed cleanup must not restore either. */
  const refuseJob = (owner: Owner, jobId: string, snapshot: DaySnapshot, refusedJobs: readonly string[]) =>
    device.use((database) =>
      inTransaction(database, async () => {
        const previous = 'day' in snapshot ? [] : await readRefusals(database, owner);
        const ids = new Set([...previous, ...refusedJobs, jobId]);
        if ('day' in snapshot) return writeDay(database, owner, snapshot, [...ids]);
        // A locked read can leave a whole day on disk while the clock already knows the job.
        const kept = await readDay(database, owner);
        if (!kept) return writeDay(database, owner, snapshot, [...ids]);
        const assignments = kept.day.assignments.filter((job) => !ids.has(job.jobId));
        await writeDay(database, owner, { ...kept, day: { ...kept.day, assignments } }, [...ids]);
      }),
    );

  const refusals = (owner: Owner) => device.use((database) => readRefusals(database, owner));
  return {
    save,
    read,
    wipe,
    refusals,
    refuseJob,
    startNew: device.replace,
    damaged: device.damaged,
    onDamage: device.onDamage,
  };
}

export type DayStore = ReturnType<typeof createDayStore>;

/** Whatever clears the session at rest wipes the day too. If one of them fails, the whole deletion did, and is repeated. */
export const clearingDay = (session: SessionStore, day: DayStore): SessionStore => ({
  ...session,
  clear: async () => {
    const deletions = await Promise.allSettled([session.clear(), inTime(day.wipe(), STORE_WAIT_MS)]);
    for (const deletion of deletions) if (deletion.status === 'rejected') throw deletion.reason;
  },
});
