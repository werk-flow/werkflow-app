import { z } from '@werkflow/contracts/zod';
import type { Database, DatabaseParts, inTransaction } from '@/store/device-store';
import type { Owner } from '@/store/day-store';

export const NO_ACCESS = 'forbidden';

const refusals = z.array(
  z.union([
    z.object({
      userId: z.string(),
      organizationId: z.string(),
      outcomeId: z.string(),
      code: z.string(),
      gates: z.array(z.string()),
      since: z.string(),
    }),
    z.object({ userId: z.string(), organizationId: z.string(), bookingId: z.string(), code: z.string() }),
    z.object({
      userId: z.string(),
      organizationId: z.string().nullable(),
      documentId: z.string().min(1).optional(),
      since: z.string(),
    }),
  ]),
);
export type Refusal = z.infer<typeof refusals>[number];

export async function refuseOutcome(
  database: Database,
  owner: Owner,
  id: string,
  code: string,
  gates: readonly string[],
  since: string,
) {
  await database.run(
    "UPDATE visit_outcomes SET state='stopped', reason=?, gates=?, since=? WHERE operation_id=? AND user_id=? AND organization_id=? AND state='sent'",
    [code, JSON.stringify(gates), since, id, owner.userId, owner.organizationId],
  );
}

export async function refuseBooking(database: Database, owner: Owner, id: string, code: string) {
  await database.run(
    "UPDATE material_bookings SET state='refused', reason=? WHERE operation_id=? AND user_id=? AND organization_id=? AND state='waiting'",
    [code, id, owner.userId, owner.organizationId],
  );
}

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
export function createRefusals(parts: DatabaseParts, transact: typeof inTransaction) {
  let loaded = false;
  const pending: z.infer<typeof refusals> = [];
  // A later read may be the first transaction that can apply the pending refusal.
  const afterCommit = new Set<() => void>();
  return {
    async remember(refusal: Refusal, onSettled?: () => void) {
      if (onSettled) afterCommit.add(onSettled);
      pending.push(refusal);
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
            for (const refusal of pending) {
              const { userId, organizationId } = refusal;
              if ('bookingId' in refusal || 'outcomeId' in refusal) {
                const id = 'bookingId' in refusal ? refusal.bookingId : refusal.outcomeId;
                if ('bookingId' in refusal) await refuseBooking(database, refusal, id, refusal.code);
                else await refuseOutcome(database, refusal, id, refusal.code, refusal.gates, refusal.since);
                await database.run(
                  'DELETE FROM operations WHERE operation_id=? AND user_id=? AND organization_id=?',
                  [id, userId, refusal.organizationId],
                );
                continue;
              }
              const { documentId, since } = refusal;
              if (documentId) {
                await refusePhoto(database, userId, organizationId ?? '', documentId, since);
                await database.run(
                  'DELETE FROM operations WHERE operation_id=? AND user_id=? AND organization_id=?',
                  [documentId, userId, organizationId ?? ''],
                );
              } else {
                // A membership refusal stops both reports and visit outcomes, including sealed operations.
                const scope = [userId, organizationId ?? ''];
                await database.run(
                  `DELETE FROM operations WHERE operation_id IN (SELECT operation_id FROM visit_outcomes
                   WHERE user_id = ?1 AND (?2 = '' OR organization_id = ?2) AND state = 'sent')`,
                  scope,
                );
                await database.run(
                  `UPDATE visit_outcomes SET state='stopped', reason=?1, since=?2, gates=NULL
                   WHERE user_id=?3 AND (?4='' OR organization_id=?4) AND state <> 'recorded' AND reason IS NOT ?1`,
                  [NO_ACCESS, since, ...scope],
                );
                await database.run(
                  `UPDATE reports SET state = 'stopped', reason = ?, since = ?
               WHERE user_id = ? AND (?4 = '' OR organization_id = ?4) AND reason IS NOT ?1`,
                  [NO_ACCESS, since, ...scope],
                );
              }
            }
          });
        for (const notify of afterCommit) notify();
        afterCommit.clear();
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
