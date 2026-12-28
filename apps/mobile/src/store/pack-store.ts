import { fieldWorkPackSchema, type FieldWorkPack } from '@werkflow/contracts/work-pack';
import { z } from '@werkflow/contracts/zod';
import type { Owner } from '@/store/day-store';
import { inTransaction, type DeviceStore } from '@/store/device-store';

/** What the phone knows of a kept pack without reading it. */
export type KeptPack = {
  jobId: string;
  /** When the pack ends, by the server. It is deleted then. */
  validUntil: number;
  /** When this phone got it, and the version of the day it got it for. */
  savedAt: number;
  dayVersion: string;
};

const keptRows = z.array(
  z.object({ job_id: z.string(), valid_until: z.number(), saved_at: z.number(), day_version: z.string() }),
);
const packRow = z.object({ pack: z.string() }).nullable();

/** The work packs of today's visits, for work without signal (decision 0010, "Device data"). */
export function createPackStore(device: DeviceStore) {
  /**
   * Keeps `pack` in place of the job's last one. Call it only while its person's session lives. The wipe
   * at its end (day-store.ts) then waits behind this write and takes the pack along.
   */
  const save = (pack: FieldWorkPack, dayVersion: string): Promise<void> =>
    device.use((database) =>
      database.run(
        `INSERT OR REPLACE INTO work_packs
          (user_id, organization_id, job_id, valid_until, saved_at, day_version, pack) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          pack.userId,
          pack.organizationId,
          pack.job.id,
          Date.parse(pack.validUntil),
          Date.now(),
          dayVersion,
          JSON.stringify(pack),
        ],
      ),
    );

  /**
   * What the phone keeps for `owner`. A pack that ended or belongs to anybody else is deleted unread, so
   * the first call after a change of organization wipes the old one's packs.
   */
  const kept = ({ userId, organizationId }: Owner): Promise<KeptPack[]> =>
    device.use(async (database) => {
      await database.run(
        'DELETE FROM work_packs WHERE valid_until <= ? OR user_id <> ? OR organization_id <> ?',
        [Date.now(), userId, organizationId],
      );
      // What is left is the owner's.
      const rows = keptRows.parse(
        await database.all('SELECT job_id, valid_until, saved_at, day_version FROM work_packs', []),
      );
      return rows.map((row) => ({
        jobId: row.job_id,
        validUntil: row.valid_until,
        savedAt: row.saved_at,
        dayVersion: row.day_version,
      }));
    });

  /** The kept pack of one job, or null. One in a shape this app version does not know is none. */
  const read = ({ userId, organizationId }: Owner, jobId: string): Promise<FieldWorkPack | null> =>
    device.use(async (database) => {
      const row = packRow.parse(
        await database.first(
          'SELECT pack FROM work_packs WHERE user_id = ? AND organization_id = ? AND job_id = ? AND valid_until > ?',
          [userId, organizationId, jobId, Date.now()],
        ),
      );
      return row && (fieldWorkPackSchema.safeParse(JSON.parse(row.pack)).data ?? null);
    });

  const remove = ({ userId, organizationId }: Owner, jobIds: readonly string[]): Promise<void> =>
    device.use((database) =>
      inTransaction(database, async () => {
        for (const jobId of jobIds)
          await database.run(
            'DELETE FROM work_packs WHERE user_id = ? AND organization_id = ? AND job_id = ?',
            [userId, organizationId, jobId],
          );
      }),
    );

  return { save, kept, read, remove };
}

export type PackStore = ReturnType<typeof createPackStore>;
