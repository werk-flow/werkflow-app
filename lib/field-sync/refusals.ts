import 'server-only';

import { createHash } from 'node:crypto';
import type { fieldSyncEnvelopeSchema } from '@werkflow/contracts/operations';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { canonicalize } from '@/lib/format/canonical-json';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { ActionResult } from '@/lib/action-result';

// The refusal record of field sync v1 (decision record 0010, the refusal record
// amendment): the server keeps each `rejected` or `conflict` operation until a
// later send of it is accepted or the office settles it. The record holds the
// caller the server identified, the kind, the outcome, the code, the device's
// times and the job or material line the payload names; never the payload's
// text. The database functions own once-per-operation and the settlement.

type FieldSyncEnvelope = z.output<typeof fieldSyncEnvelopeSchema>;

/** An operation of a named kind and the caller's organization, with the verdict it was answered. */
export type FieldSyncAnsweredOperation = { envelope: FieldSyncEnvelope; verdict: FieldSyncVerdict };

const optionalId = uuidSchema.nullish().catch(null);

/**
 * The job or line a payload names, read the same way for every kind: its own
 * `jobId` and `lineId`, a clock selection's job, or the one job a correction's
 * proposed facts share. Anything else is no subject.
 */
const subjectSchema = z
  .object({
    jobId: optionalId,
    lineId: optionalId,
    selection: z.object({ jobId: optionalId }).nullish().catch(null),
    proposedFacts: z.array(z.object({ jobId: optionalId }).catch({ jobId: null })).catch([]),
  })
  .catch({ jobId: null, lineId: null, selection: null, proposedFacts: [] });

type Subject = z.output<typeof subjectSchema>;

function subjectJobId(subject: Subject): string | null {
  const factJobs = new Set(
    subject.proposedFacts.flatMap((fact) => (fact.jobId ? [fact.jobId.toLowerCase()] : [])),
  );
  const [onlyFactJob] = factJobs.size === 1 ? factJobs : [];
  return subject.jobId ?? subject.selection?.jobId ?? onlyFactJob ?? null;
}

/** Binds a settlement to the operation that was refused: another kind or content under its id settles nothing. */
function operationFingerprint(envelope: FieldSyncEnvelope): string {
  const operation = { kind: envelope.kind, capturedAt: envelope.capturedAt, payload: envelope.payload };
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(operation)))
    .digest('hex');
}

/**
 * The instants PostgreSQL holds as written here, years 0001 to 9999. The
 * envelope also accepts year 0000 and offsets that normalize past 9999; such
 * an operation is not recorded, so it cannot fail the rest of its batch.
 */
const STORABLE_INSTANT = /^(?!0000)\d{4}-/;

const RECORDED_OUTCOMES: ReadonlySet<FieldSyncVerdict['outcome']> = new Set([
  'rejected',
  'conflict',
  'accepted',
  'replayed',
]);

/**
 * Records each refusal of the batch and settles a refusal that a later send
 * of its operation got through. A `retry` is neither. A failure is logged and
 * changes no answer: the device keeps showing the refusal until it is settled.
 */
export async function recordFieldSyncVerdicts(
  context: ActionContext,
  answered: readonly FieldSyncAnsweredOperation[],
): Promise<void> {
  try {
    const verdicts = answered
      .filter(
        ({ envelope, verdict }) =>
          RECORDED_OUTCOMES.has(verdict.outcome) &&
          STORABLE_INSTANT.test(envelope.capturedAt) &&
          STORABLE_INSTANT.test(envelope.sentAt),
      )
      .map(({ envelope, verdict }) => {
        const subject = subjectSchema.parse(envelope.payload);
        return {
          operationId: envelope.operationId,
          kind: envelope.kind,
          outcome: verdict.outcome,
          code: verdict.code,
          fingerprint: operationFingerprint(envelope),
          capturedAt: envelope.capturedAt,
          sentAt: envelope.sentAt,
          jobId: subjectJobId(subject),
          lineId: subject.lineId ?? null,
        };
      });
    if (verdicts.length === 0) return;
    const { error } = await createSupabaseAdminClient().rpc('record_field_sync_verdicts', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_verdicts: verdicts,
    });
    if (error) logError('recordFieldSyncVerdicts: record failed', error);
  } catch (error) {
    // best-effort: the verdict the phone gets stands without its record, and the phone keeps showing the refusal.
    logError('recordFieldSyncVerdicts: record failed', error);
  }
}

/** Every way a settlement writes nothing. */
type RefusalSettleError = 'not_authorized' | 'not_found' | 'settle_failed';

/** The database function's refusals by their message; anything else is a write that did not complete. */
const SETTLE_REFUSALS: Readonly<Record<string, RefusalSettleError>> = {
  not_authorized: 'not_authorized',
  not_found: 'not_found',
};

/**
 * The office settles one refusal of the caller's organization, without a note.
 * Admin and Büro only; the database function checks the actor and the
 * organization again. A refusal somebody or a later send settled before
 * stays as it was, and the call succeeds: it is off the list either way.
 */
export async function settleFieldSyncRefusal(
  context: ActionContext,
  refusalId: string,
): Promise<ActionResult<object, RefusalSettleError>> {
  if (!canDoOfficeWork(context.role)) return { success: false, error: 'not_authorized' };
  const { error } = await createSupabaseAdminClient().rpc('settle_field_sync_refusal', {
    p_organization_id: context.orgId,
    p_actor_id: context.userId,
    p_refusal_id: refusalId,
  });
  if (!error) return { success: true };
  const refusal = SETTLE_REFUSALS[error.message];
  if (refusal) return { success: false, error: refusal };
  logError('settleFieldSyncRefusal: settlement failed', error);
  return { success: false, error: 'settle_failed' };
}
