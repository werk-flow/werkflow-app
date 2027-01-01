import { z } from '@werkflow/contracts/zod';
import { stopTimeEvent, timeStopSchema, type WaitingStops } from '@/outbox/time-stop';
import type { Database, DatabaseParts, inTransaction } from '@/store/device-store';
import type { Owner } from '@/store/day-store';

export const NO_ACCESS = 'forbidden';

const refusals = z.array(
  z.union([
    timeStopSchema,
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
      organizationId: z.string(),
      decisionId: z.string(),
      reason: z.string(),
      since: z.string(),
    }),
    z.object({
      userId: z.string(),
      organizationId: z.string(),
      draftOperationId: z.string(),
      since: z.string(),
    }),
    z.object({
      userId: z.string(),
      organizationId: z.string().nullable(),
      documentId: z.string().min(1).optional(),
      since: z.string(),
    }),
  ]),
);
export type Refusal = z.infer<typeof refusals>[number];

/** Every organization the server let the person into at `since`. */
export type MembershipList = { userId: string; memberships: readonly string[]; since: string };

/** Where unsent work lies that no lost membership stopped yet. Time is not part of it: it stays its person's. */
const UNLISTED = `SELECT DISTINCT organization_id FROM (
  SELECT user_id, organization_id FROM reports WHERE reason IS NOT '${NO_ACCESS}'
  UNION ALL SELECT user_id, organization_id FROM customer_decisions WHERE lost_at IS NULL
  UNION ALL SELECT user_id, organization_id FROM visit_outcomes
    WHERE state <> 'recorded' AND reason IS NOT '${NO_ACCESS}'
  UNION ALL SELECT user_id, organization_id FROM material_bookings WHERE state <> 'recorded' AND lost_at IS NULL
) WHERE user_id = ? AND organization_id NOT IN (SELECT value FROM json_each(?))`;
const organizationRows = z.array(z.object({ organization_id: z.string() }));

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
export function createRefusals(
  parts: Pick<DatabaseParts, 'readRefusals' | 'writeRefusals'>,
  transact: typeof inTransaction,
  /** Told once, when the secure store answers with refusals of an earlier run. */
  onFound: () => void = () => undefined,
) {
  let loaded = false;
  /** Whether the secure store lacks a pending refusal, so a restart would lose it. */
  let unsaved = false;
  const pending: z.infer<typeof refusals> = [];
  /** Lists the stored work was not compared with yet. A failed read leaves them for the next use. */
  const lists: MembershipList[] = [];
  // A later read may be the first transaction that can apply the pending refusal.
  const afterCommit = new Set<() => void>();
  return {
    async remember(refusal: Refusal, onSettled?: () => void) {
      if (onSettled) afterCommit.add(onSettled);
      pending.push(refusal);
      unsaved = true;
      await load();
      await save();
    },
    /** The stops of time events the database has not taken. */
    timeStops: (): WaitingStops => ({
      stops: pending.filter((refusal) => 'timeEventId' in refusal),
      known: loaded,
    }),
    /** The next `apply` refuses each organization that holds unsent work and is missing in the list. */
    compare: (list: MembershipList): void => void lists.push(list),
    async apply(database: Database) {
      // Even if an older marker is locked, record fresh refusals in SQLite.
      // Let the read failure propagate so no send skips the unknown marker.
      const left: Refusal[] = [];
      try {
        try {
          for (let [list] = lists; list; [list] = lists) {
            const { userId, memberships, since } = list;
            const rows = await database.all(UNLISTED, [userId, JSON.stringify(memberships)]);
            for (const { organization_id: organizationId } of organizationRows.parse(rows)) {
              pending.push({ userId, organizationId, since });
              unsaved = true;
            }
            lists.shift();
          }
        } finally {
          // Also after a failed comparison: the transaction below may fail as well.
          await load();
          if (unsaved) await save().catch(() => undefined);
        }
      } finally {
        if (pending.length)
          await transact(database, async () => {
            for (const refusal of pending) {
              if ('timeEventId' in refusal) {
                if (!(await stopTimeEvent(database, refusal))) left.push(refusal);
                continue;
              }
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
              if ('decisionId' in refusal) {
                if (refusal.reason === NO_ACCESS)
                  await database.run(
                    `UPDATE reports SET reason='forbidden', since=?1
                    WHERE user_id=?2 AND organization_id=?3 AND state='stopped' AND report_id IN
                    (SELECT report_id FROM customer_decisions WHERE user_id=?2 AND organization_id=?3 AND operation_id=?4 AND lost_at IS NULL)`,
                    [refusal.since, userId, refusal.organizationId, refusal.decisionId],
                  );
                await database.run(
                  `UPDATE customer_decisions SET progress=?1, lost_at=CASE WHEN ?1='forbidden' THEN ?2 END
                   WHERE operation_id=?3 AND user_id=?4 AND organization_id=?5 AND lost_at IS NULL`,
                  [refusal.reason, refusal.since, refusal.decisionId, userId, refusal.organizationId],
                );
                continue;
              }
              if ('draftOperationId' in refusal) {
                const key = [refusal.draftOperationId, userId, refusal.organizationId];
                await database.run(
                  `UPDATE reports SET state='stopped', reason=?1, since=?2
                   WHERE report_id=(SELECT json_extract(payload,'$.artifactId') FROM operations
                     WHERE operation_id=?3 AND user_id=?4 AND organization_id=?5)
                   AND user_id=?4 AND organization_id=?5 AND state='sent'`,
                  [NO_ACCESS, refusal.since, ...key],
                );
                await database.run(
                  'DELETE FROM operations WHERE operation_id=? AND user_id=? AND organization_id=?',
                  key,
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
                // A membership refusal also stops decisions whose reports already arrived.
                const scope = [userId, organizationId ?? ''];
                await database.run(
                  `UPDATE customer_decisions SET lost_at=?1
                   WHERE user_id=?2 AND (?3='' OR organization_id=?3) AND lost_at IS NULL`,
                  [since, ...scope],
                );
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
                  `DELETE FROM operations WHERE operation_id IN (SELECT operation_id FROM material_bookings
                   WHERE user_id = ?1 AND (?2 = '' OR organization_id = ?2) AND state = 'waiting')`,
                  scope,
                );
                await database.run(
                  `UPDATE material_bookings SET state='refused', reason=?1, lost_at=?2
                   WHERE user_id=?3 AND (?4='' OR organization_id=?4) AND state <> 'recorded' AND lost_at IS NULL`,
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
      if (pending.length === left.length) return;
      await parts.writeRefusals(left.length ? JSON.stringify(left) : null);
      pending.splice(0, pending.length, ...left);
      unsaved = false;
    },
  };
  async function save() {
    await parts.writeRefusals(JSON.stringify(pending));
    unsaved = false;
  }
  async function load() {
    if (loaded) return;
    const saved = await parts.readRefusals();
    if (saved) pending.unshift(...refusals.parse(JSON.parse(saved)));
    loaded = true;
    if (saved) onFound();
  }
}
