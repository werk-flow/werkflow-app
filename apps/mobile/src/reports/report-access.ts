import { z } from '@werkflow/contracts/zod';
import type { Database, DatabaseParts, inTransaction } from '@/store/device-store';
import type { Binding } from '@/session/session';

export const NO_ACCESS = 'forbidden';

const refusals = z.array(
  z.object({
    userId: z.string(),
    organizationId: z.string().nullable(),
    documentId: z.string().min(1).optional(),
    since: z.string(),
  }),
);

export async function refusePhoto(
  database: Database,
  userId: string,
  organizationId: string,
  documentId: string,
  since: string,
) {
  const key = [documentId, userId, organizationId];
  await database.run(
    "UPDATE photos SET state='stopped', reason=? WHERE document_id=? AND user_id=? AND organization_id=?",
    [NO_ACCESS, ...key],
  );
  await database.run(
    `UPDATE reports SET state='stopped', reason=?, since=? WHERE user_id=? AND organization_id=?
    AND report_id=(SELECT report_id FROM photos WHERE document_id=?) AND reason IS NOT ?1`,
    [NO_ACCESS, since, userId, organizationId, documentId],
  );
}

/** Serialized on the database queue. A full database must not undo the server's refusal on rejoining.
 * Keep just the denied scope and date in the secure store until the database can take them. */
export function createReportAccess(parts: DatabaseParts, transact: typeof inTransaction) {
  let loaded = false;
  const pending: z.infer<typeof refusals> = [];
  return {
    async revoke(
      { userId, organizationId }: Pick<Binding, 'userId' | 'organizationId'>,
      documentId?: string,
    ) {
      pending.push({ userId, organizationId, documentId, since: new Date().toISOString() });
      await load();
      await parts.writeRefusals(JSON.stringify(pending));
    },
    async apply(database: Database) {
      // Even if an older marker is locked, record fresh refusals in SQLite.
      // Let the read failure propagate so no send skips the unknown marker.
      try {
        await load();
      } finally {
        if (pending.length)
          await transact(database, async () => {
            for (const { userId, organizationId, documentId, since } of pending) {
              if (documentId) {
                await refusePhoto(database, userId, organizationId ?? '', documentId, since);
                await database.run(
                  'DELETE FROM operations WHERE operation_id=? AND user_id=? AND organization_id=?',
                  [documentId, userId, organizationId ?? ''],
                );
              } else
                await database.run(
                  `UPDATE reports SET state = 'stopped', reason = ?, since = ?
               WHERE user_id = ? AND (?4 = '' OR organization_id = ?4) AND reason IS NOT ?1`,
                  [NO_ACCESS, since, userId, organizationId ?? ''],
                );
            }
          });
      }
      if (!pending.length) return;
      await parts.writeRefusals(null);
      pending.length = 0;
    },
  };
  async function load() {
    if (loaded) return;
    const saved = await parts.readRefusals();
    if (saved) pending.unshift(...refusals.parse(JSON.parse(saved)));
    loaded = true;
  }
}
