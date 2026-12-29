import { customerDecisionPayloadSchema } from '@werkflow/contracts/customer-decision';
import { uuidSchema } from '@werkflow/contracts/uuid';
import { z } from '@werkflow/contracts/zod';
import { isPastUnsentLimit } from '@werkflow/domain/draft-limits';
import type { Owner } from '@/store/day-store';
import { inTransaction, type DeviceStore } from '@/store/device-store';
import { NO_ACCESS } from '@/store/refusals';

// Each step is durable before dispatch. Only 'uploading' can have an unanswered PUT.
// Both operations have their own idempotency key and can be replayed as saved.
const steps = ['draft_accepted', 'ticket', 'uploading', 'registering', 'deciding'] as const;
type Step = (typeof steps)[number];
export const READY_DECISIONS = `lost_at IS NULL AND progress IN ('${steps.join("','")}')`;
export const DECISION_SINCE = 'coalesce(resent_at, captured_at)';
const MINE = 'operation_id=? AND user_id=? AND organization_id=?';
const row = z.object({
  operation_id: uuidSchema,
  job_id: uuidSchema,
  report_id: uuidSchema,
  revision_id: uuidSchema,
  captured_at: z.iso.datetime(),
  since: z.iso.datetime(),
  payload: z.string(),
  png: z.unknown(),
  progress: z.enum(steps),
});
const windowRow = row.pick({ since: true }).nullable();
export const decisionRefusal = z
  .enum([
    NO_ACCESS,
    'office_changed',
    'version_conflict',
    'idempotency_conflict',
    'invalid',
    'not_found',
    'refused',
  ])
  .catch('refused');
// A conflict can come from the ticket or registration too. Keep proof that it was
// the decision itself that was refused before discarding a registered signature.
const REGISTERED = 'registered:';
export const refusalCode = (progress: string) =>
  progress.startsWith(REGISTERED) ? progress.slice(REGISTERED.length) : progress;

export type DecisionRefusal = z.infer<typeof decisionRefusal>;

/** Keep the operation and ink together through registration and the decision's own receipt. */
export function deliveryStore(device: DeviceStore) {
  return {
    list: (owner: Owner) =>
      device.useAfterRefusals(async (db) =>
        z
          .array(z.object({ operation_id: z.string() }))
          .parse(
            await db.all(
              `SELECT operation_id FROM customer_decisions WHERE user_id=? AND organization_id=? AND ${READY_DECISIONS}`,
              [owner.userId, owner.organizationId],
            ),
          ),
      ),
    async read(owner: Owner, operationId: string, current: () => boolean) {
      const key = [operationId, owner.userId, owner.organizationId];
      const saved = await device.useAfterRefusals(async (db) =>
        row.nullable().parse(
          await db.first(
            `SELECT operation_id, job_id, report_id, revision_id, captured_at, ${DECISION_SINCE} AS since, payload, png, progress
             FROM customer_decisions WHERE ${MINE} AND ${READY_DECISIONS}`,
            key,
          ),
        ),
      );
      if (!saved) return null;
      const { captured_at: capturedAt, job_id: jobId, png } = saved;
      const payload = customerDecisionPayloadSchema.parse(JSON.parse(saved.payload));
      if (
        payload.recorderId !== owner.userId ||
        payload.artifactId !== saved.report_id ||
        payload.revisionId !== saved.revision_id ||
        JSON.stringify(payload) !== saved.payload ||
        (payload.signature ? !(png instanceof Uint8Array) : png !== null)
      )
        return null;
      let progress = saved.progress;
      const where = `WHERE ${MINE} AND progress=? AND lost_at IS NULL`;
      const eligible = (since: string) => current() && !isPastUnsentLimit({ updatedAt: since });
      if (!eligible(saved.since)) return null;

      return {
        operationId,
        jobId,
        capturedAt,
        payload,
        png,
        get progress() {
          return progress;
        },
        maySend: () =>
          device.useAfterRefusals(async (db) => {
            // The recorder may have renewed delivery while the previous request was in flight.
            const latest = windowRow.parse(
              await db.first(`SELECT ${DECISION_SINCE} AS since FROM customer_decisions ${where}`, [
                ...key,
                progress,
              ]),
            );
            return !!latest && eligible(latest.since);
          }),
        advance: async (next: Step | 'accepted') => {
          await device.useAfterRefusals((db) =>
            inTransaction(db, async () => {
              const values = [...key, progress];
              if (next === 'accepted' && progress !== 'deciding') throw new Error('Decision not dispatched');
              if (next === 'accepted') await db.run(`DELETE FROM customer_decisions ${where}`, values);
              else await db.run(`UPDATE customer_decisions SET progress=? ${where}`, [next, ...values]);
              // The age limit stops the next dispatch. An answer already in flight still counts.
              if (!(await db.first('SELECT 1 WHERE changes()=1')) || !current())
                throw new Error('Decision unavailable');
            }),
          );
          if (next !== 'accepted') progress = next;
        },
        stop: (code: string, confirmed = false) =>
          device.rememberRefusal({
            ...owner,
            decisionId: operationId,
            reason:
              confirmed && progress === 'deciding' && payload.signature
                ? REGISTERED + decisionRefusal.parse(code)
                : decisionRefusal.parse(code),
            since: new Date().toISOString(),
          }),
      };
    },
  };
}

export type DeliveryStore = ReturnType<typeof deliveryStore>;
export type Delivery = NonNullable<Awaited<ReturnType<DeliveryStore['read']>>>;
