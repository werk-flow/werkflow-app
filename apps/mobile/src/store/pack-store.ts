import { fieldWorkPackSchema, type FieldWorkPack } from '@werkflow/contracts/work-pack';
import { z } from '@werkflow/contracts/zod';
import { readBookings } from '@/material/booking-store';
import { reconcileBookings } from '@/material/pack-bookings';
import type { Owner } from '@/store/day-store';
import { inTransaction, type Database, type DeviceStore } from '@/store/device-store';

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
const operationIds = z
  .array(z.object({ operation_id: z.string() }))
  .transform((rows) => new Set(rows.map((row) => row.operation_id)));
const dropPack = (database: Database, { userId, organizationId }: Owner, jobId: string) =>
  database.run('DELETE FROM work_packs WHERE user_id = ? AND organization_id = ? AND job_id = ?', [
    userId,
    organizationId,
    jobId,
  ]);

const packRow = z.object({ pack: z.string() }).nullable();

async function readPack(database: Database, { userId, organizationId }: Owner, jobId: string) {
  const row = packRow.parse(
    await database.first(
      'SELECT pack FROM work_packs WHERE user_id = ? AND organization_id = ? AND job_id = ? AND valid_until > ?',
      [userId, organizationId, jobId, Date.now()],
    ),
  );
  return row && (fieldWorkPackSchema.safeParse(JSON.parse(row.pack)).data ?? null);
}

const writePack = (database: Database, pack: FieldWorkPack, dayVersion: string) =>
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
  );

/** The work packs of today's visits, for work without signal (decision 0010, "Device data"). */
export function createPackStore(device: DeviceStore, onCounted?: (ids: ReadonlySet<string>) => void) {
  const recorded = ({ userId, organizationId }: Owner) =>
    device.use(async (database) =>
      operationIds.parse(
        await database.all(
          `SELECT operation_id FROM material_bookings WHERE user_id = ?1 AND organization_id = ?2 AND state = 'recorded'
           UNION ALL SELECT operation_id FROM visit_outcomes WHERE user_id = ?1 AND organization_id = ?2 AND state = 'recorded'`,
          [userId, organizationId],
        ),
      ),
    );

  // The phone holds an accepted booking only to supplement its old pack. Both leave in one step.
  async function discard(
    database: Database,
    remove: () => Promise<void>,
    condition: (job: string) => string,
    values: (string | number)[],
  ) {
    let ids = new Set<string>();
    await inTransaction(database, async () => {
      ids = operationIds.parse(
        await database.all(
          `DELETE FROM material_bookings WHERE state = 'recorded' AND (${condition("json_extract(booking, '$.jobId')")}) RETURNING operation_id`,
          values,
        ),
      );
      const outcomes = operationIds.parse(
        await database.all(
          `DELETE FROM visit_outcomes WHERE state = 'recorded' AND (${condition('job_id')}) RETURNING operation_id`,
          values,
        ),
      );
      for (const id of outcomes) ids.add(id);
      await remove();
    });
    if (ids.size) onCounted?.(ids);
  }

  /** A null version means the job is open but does not belong in the offline store. */
  const save = (
    fresh: FieldWorkPack,
    dayVersion: string | null,
    before: ReadonlySet<string> = new Set(),
    shown: FieldWorkPack | null = null,
  ) =>
    device.use(async (database) => {
      const bookings = (await readBookings(database, fresh)).filter(
        (row) => row.jobId === fresh.job.id && (row.state === 'waiting' || row.state === 'recorded'),
      );
      const prior = bookings.length ? (shown ?? (await readPack(database, fresh, fresh.job.id))) : null;
      const { pack, counted } = reconcileBookings(fresh, prior, bookings, before);
      const recordedVisit = await database.first(
        "SELECT operation_id FROM visit_outcomes WHERE user_id=? AND organization_id=? AND job_id=? AND state='recorded'",
        [fresh.userId, fresh.organizationId, fresh.job.id],
      );
      const visitId = z.object({ operation_id: z.string() }).nullable().parse(recordedVisit)?.operation_id;
      const retireVisit = visitId && before.has(visitId);
      // Outside today's cache there is no pack to supplement, even for an omitted line.
      if (dayVersion === null) {
        for (const { operationId, lineId, itemId } of bookings)
          if (
            before.has(operationId) &&
            !fresh.materialLines.items.some((line) => line.id === lineId && line.itemId === itemId)
          )
            counted.add(operationId);
        if (!counted.size && !retireVisit) return { pack, notStored: false };
      }
      try {
        await inTransaction(database, async () => {
          if (dayVersion !== null) await writePack(database, pack, dayVersion);
          else await dropPack(database, pack, pack.job.id);
          if (retireVisit)
            await database.run(
              "DELETE FROM visit_outcomes WHERE operation_id=? AND user_id=? AND organization_id=? AND state='recorded'",
              [visitId, pack.userId, pack.organizationId],
            );
          for (const id of counted)
            await database.run(
              "DELETE FROM material_bookings WHERE operation_id = ? AND user_id = ? AND organization_id = ? AND state = 'recorded'",
              [id, pack.userId, pack.organizationId],
            );
        });
      } catch {
        // The previous quantities and the local adjustments still stand together.
        return { pack: reconcileBookings(fresh, prior, bookings, new Set()).pack, notStored: true };
      }
      if (retireVisit) counted.add(visitId);
      if (counted.size) onCounted?.(counted);
      return { pack, notStored: false };
    });

  /**
   * What the phone keeps for `owner`. A pack that ended or belongs to anybody else is deleted unread, so
   * the first call after a change of organization wipes the old one's packs.
   */
  const kept = ({ userId, organizationId }: Owner): Promise<KeptPack[]> =>
    device.use(async (database) => {
      const now = Date.now();
      await discard(
        database,
        () =>
          database.run(
            'DELETE FROM work_packs WHERE valid_until <= ? OR user_id <> ? OR organization_id <> ?',
            [now, userId, organizationId],
          ),
        (job) => `user_id <> ? OR organization_id <> ? OR ${job} IN
        (SELECT job_id FROM work_packs WHERE user_id = ? AND organization_id = ? AND valid_until <= ?)`,
        [userId, organizationId, userId, organizationId, now],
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
  const read = (owner: Owner, jobId: string): Promise<FieldWorkPack | null> =>
    device.use((database) => readPack(database, owner, jobId));

  const remove = (owner: Owner, jobIds: readonly string[]): Promise<void> =>
    device.use((database) =>
      discard(
        database,
        async () => {
          for (const jobId of jobIds) await dropPack(database, owner, jobId);
        },
        (job) => `user_id = ? AND organization_id = ? AND ${job} IN (SELECT value FROM json_each(?))`,
        [owner.userId, owner.organizationId, JSON.stringify(jobIds)],
      ),
    );

  return { save, kept, read, remove, recorded };
}

export type PackStore = ReturnType<typeof createPackStore>;
