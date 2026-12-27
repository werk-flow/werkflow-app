import type { FieldSyncToday } from '@werkflow/contracts/today';
import { z } from '@werkflow/contracts/zod';
import type { SessionStore } from '@/session/session-store';
import { storedDaySchema } from '@/store/day-schema';
import { inTransaction, type Database, type DeviceStore } from '@/store/device-store';

/** Whose rows a reader gets. There is no way to ask for anybody's. */
export type Owner = { readonly userId: string; readonly organizationId: string };

/** A day, and when the server last confirmed it by the phone's clock; null while nobody knows. */
export type KeptDay = {
  readonly day: FieldSyncToday;
  readonly confirmedAt: string | null;
  readonly refusedJobs?: readonly string[];
};

const writeDay = (database: Database, { day, confirmedAt, refusedJobs }: KeptDay) =>
  database.run(
    'INSERT OR REPLACE INTO day_snapshots (user_id, organization_id, valid_until, snapshot) VALUES (?, ?, ?, ?)',
    [
      day.userId,
      day.organizationId,
      Date.parse(day.validUntil),
      JSON.stringify({ ...day, confirmedAt, refusedJobs }),
    ],
  );

const rowSchema = z.object({ snapshot: z.string() });

/** The day the phone keeps for work without signal (decision 0010, "Device data"). */
export function createDayStore(device: DeviceStore) {
  /**
   * Keeps `day` in place of every other one: a phone holds the day of one person. Call it only while that
   * person's session lives. The wipe at its end then waits behind this write and takes the day along.
   */
  const save = (kept: KeptDay): Promise<void> =>
    device.use((database) =>
      inTransaction(database, async () => {
        await database.exec('DELETE FROM day_snapshots');
        await writeDay(database, kept);
      }),
    );

  /**
   * The stored day of `owner`, or null. A day that ended or belongs to anybody else is deleted unread. So
   * the first read after a change of organization wipes the old one's day, and each later read repeats
   * what failed.
   */
  const read = ({ userId, organizationId }: Owner): Promise<KeptDay | null> =>
    device.use(async (database) => {
      await database.run(
        'DELETE FROM day_snapshots WHERE valid_until <= ? OR user_id <> ? OR organization_id <> ?',
        [Date.now(), userId, organizationId],
      );
      // What is left is the owner's.
      const row = await database.first('SELECT snapshot FROM day_snapshots');
      if (row === null) return null;
      // A day in the shape of another app version is none. The server's next answer replaces it.
      const stored = storedDaySchema.safeParse(JSON.parse(rowSchema.parse(row).snapshot)).data;
      if (!stored) return null;
      const { confirmedAt, refusedJobs, ...day } = stored;
      return { day, confirmedAt, ...(refusedJobs && { refusedJobs }) };
    });

  /** Deletes what the phone keeps only to show it: every stored day and work pack, and each clock no unsent time stands on. */
  const wipe = (): Promise<void> =>
    device.wipe((database) =>
      inTransaction(database, async () => {
        await database.exec('DELETE FROM day_snapshots');
        await database.exec('DELETE FROM work_packs');
        await database.exec(
          'DELETE FROM time_clocks WHERE (user_id, organization_id) NOT IN (SELECT user_id, organization_id FROM time_events)',
        );
      }),
    );

  /** Redact both sources before attempting physical deletion. Failed cleanup must not restore either. */
  const refuseJob = ({ userId, organizationId }: Owner, jobId: string, kept: KeptDay | null) =>
    device.use((database) =>
      inTransaction(database, async () => {
        await database.run(
          "UPDATE work_packs SET valid_until = 0, pack = 'null' WHERE user_id = ? AND organization_id = ? AND job_id = ?",
          [userId, organizationId, jobId],
        );
        if (kept) await writeDay(database, kept);
        else
          await database.run(
            "UPDATE day_snapshots SET snapshot = 'null', valid_until = 0 WHERE user_id = ? AND organization_id = ?",
            [userId, organizationId],
          );
      }),
    );

  return { save, read, wipe, refuseJob, startNew: device.replace };
}

export type DayStore = ReturnType<typeof createDayStore>;

/** Whatever clears the session at rest wipes the day too. If one of them fails, the whole deletion did, and is repeated. */
export const clearingDay = (session: SessionStore, day: DayStore): SessionStore => ({
  ...session,
  clear: async () => {
    const deletions = await Promise.allSettled([session.clear(), day.wipe()]);
    for (const deletion of deletions) if (deletion.status === 'rejected') throw deletion.reason;
  },
});
