import { customerDecisionFieldsSchema } from '@werkflow/contracts/customer-decision';
import { fieldArtifactSchema, type FieldArtifact } from '@werkflow/contracts/field-artifact';
import { uuidSchema, isUuid } from '@werkflow/contracts/uuid';
import {
  workArtifactDraftSchema,
  type WorkArtifactDraftInput,
} from '@werkflow/contracts/work-artifact-draft';
import { z } from '@werkflow/contracts/zod';
import { isPastUnsentLimit, noAccessTimeOver } from '@werkflow/domain/draft-limits';
import {
  DECISION_SINCE,
  READY_DECISIONS,
  decisionRefusal,
  refusalCode,
} from '@/customer-decisions/delivery-store';
import {
  canCompare,
  storableDecision,
  decisionEdit,
  draftProgress,
  signableDraft,
  type decisionPayload,
} from '@/customer-decisions/rules';
import type { OperationAnswer } from '@/operations/operation-store';
import type { StoredReport } from '@/reports/report-store';
import type { Owner } from '@/store/day-store';
import { NO_ACCESS } from '@/store/refusals';
import { inTransaction, type Database, type DeviceStore } from '@/store/device-store';

export type HasPhotoFiles = (photos: StoredReport['photos']) => Promise<boolean>;

export type Capture<T = WorkArtifactDraftInput> = {
  draft: T;
  changedAt: string;
  draftOperationId: string;
  wording: string;
  operationId: string;
  capturedAt: string;
  payload: NonNullable<ReturnType<typeof decisionPayload>>;
  png: Uint8Array | null;
};

const MINE = 'user_id=? AND organization_id=? AND report_id=?';
const key = (owner: Owner, id: string) => [owner.userId, owner.organizationId, id];
const WINDOW_FIELDS = `${DECISION_SINCE} AS since, (${READY_DECISIONS}) AS deliverable`;
const status = z.object({
  operation_id: z.string(),
  revision_id: z.string(),
  since: z.string(),
  deliverable: z.number(),
  progress: z.string(),
  lost_at: z.string().nullable(),
});

function deliveryWindow(row: Pick<z.infer<typeof status>, 'since' | 'deliverable'>) {
  const expired = isPastUnsentLimit({ updatedAt: row.since });
  return { expired, canResend: expired && row.deliverable === 1 };
}

export const decisionAnswer = customerDecisionFieldsSchema.shape.decision.nullable().catch(null);
const waiting = status.pick({ since: true, deliverable: true, progress: true, lost_at: true }).extend({
  reportId: z.string(),
  jobId: z.string(),
  title: z.string().catch(''),
  answer: decisionAnswer,
});

/** One read for the list, with the same renewal rule that the write checks again. */
export async function waitingDecisions(db: Database, owner: Owner) {
  const rows = z.array(waiting).parse(
    await db.all(
      `SELECT report_id AS reportId, job_id AS jobId, ${WINDOW_FIELDS}, progress, lost_at,
              CASE WHEN lost_at IS NULL AND json_valid(draft) AND json_type(draft, '$.title') = 'text'
                   THEN json_extract(draft, '$.title') END AS title,
              CASE WHEN lost_at IS NULL AND json_valid(payload) THEN json_extract(payload, '$.decision') END AS answer
       FROM customer_decisions WHERE user_id = ? AND organization_id = ?
       AND NOT EXISTS (SELECT 1 FROM reports WHERE reports.report_id = customer_decisions.report_id)`,
      [owner.userId, owner.organizationId],
    ),
  );
  return rows.map(({ since, deliverable, progress, lost_at, ...summary }) => ({
    ...summary,
    // Losing membership stamps lost_at without changing the last delivery step.
    refusal: lost_at !== null ? NO_ACCESS : deliverable ? null : decisionRefusal.parse(refusalCode(progress)),
    canResend: deliveryWindow({ since, deliverable }).canResend,
  }));
}

async function pending(database: Database, owner: Owner, id: string) {
  const row = status
    .nullable()
    .parse(
      await database.first(
        `SELECT operation_id, revision_id, ${WINDOW_FIELDS}, progress, lost_at FROM customer_decisions WHERE ${MINE}`,
        key(owner, id),
      ),
    );
  if (!row) return null;
  return {
    operationId: row.operation_id,
    revisionId: row.revision_id,
    progress: refusalCode(row.progress),
    edit: decisionEdit(row.progress, row.lost_at !== null),
    ...deliveryWindow(row),
  };
}

/** The report already arrived. Only its recorder's explicit resend restarts the delivery window. */
export async function renewDecision(db: Database, owner: Owner, id: string) {
  if (!(await pending(db, owner, id))?.canResend) throw new Error('Decision unavailable');
  await db.run(`UPDATE customer_decisions SET resent_at=? WHERE ${MINE} AND ${READY_DECISIONS}`, [
    new Date().toISOString(),
    ...key(owner, id),
  ]);
}

async function freeze(
  database: Database,
  owner: Owner,
  jobId: string,
  capture: Capture<WorkArtifactDraftInput | FieldArtifact>,
  progress: 'local' | 'draft_accepted',
) {
  const { draft, draftOperationId, changedAt, wording, operationId, capturedAt, payload, png } = capture;
  await database.run(
    `INSERT INTO customer_decisions
     (user_id, organization_id, report_id, job_id, revision_id, draft_operation_id, changed_at,
      draft, wording, operation_id, captured_at, payload, png, progress)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULLIF(?, ''), ?)`,
    [
      ...key(owner, draft.artifactId),
      jobId,
      draft.revisionId,
      draftOperationId,
      changedAt,
      JSON.stringify(draft),
      wording,
      operationId,
      capturedAt,
      JSON.stringify(payload),
      png ?? '',
      progress,
    ],
  );
}

const conflictRow = z.object({
  operation_id: uuidSchema,
  revision_id: uuidSchema,
  job_id: uuidSchema,
  progress: z.string(),
  reason: z.string().nullable(),
  draft: z.string(),
  payload: z.string(),
});

async function conflict(db: Database, owner: Owner, id: string) {
  const row = conflictRow.nullable().parse(
    await db.first(
      `SELECT operation_id, revision_id, job_id, progress, reason, draft, payload
     FROM customer_decisions LEFT JOIN reports USING (user_id,organization_id,job_id,report_id)
     WHERE ${MINE} AND lost_at IS NULL`,
      key(owner, id),
    ),
  );
  if (!row) return null;
  const stoppedDraft = row.progress === 'draft_conflict';
  const code = stoppedDraft ? row.reason : refusalCode(row.progress);
  if (!canCompare(code)) return null;
  const draft = z.union([workArtifactDraftSchema, fieldArtifactSchema]).parse(JSON.parse(row.draft));
  const answer = storableDecision.parse(JSON.parse(row.payload));
  if (
    draft.artifactId !== id ||
    answer.artifactId !== id ||
    draft.revisionId !== row.revision_id ||
    answer.revisionId !== row.revision_id ||
    answer.recorderId !== owner.userId ||
    ('authorId' in draft &&
      (draft.authorId !== owner.userId ||
        draft.jobId !== row.job_id ||
        draft.visibility !== 'customer_facing'))
  )
    return null;
  return {
    draft,
    operationId: row.operation_id,
    jobId: row.job_id,
    stoppedDraft,
    signed: !!answer.signature,
    documentId: !stoppedDraft && code !== row.progress ? answer.signature?.documentId : undefined,
  };
}

type Conflict = NonNullable<Awaited<ReturnType<typeof conflict>>>;

/** Reads again under the write lock. A photo can change without changing the report's timestamp. */
export function createDecisionStore(
  device: DeviceStore,
  readReports: (database: Database, owner: Owner) => Promise<StoredReport[]>,
  forget: (db: Database, id: string) => Promise<void>,
) {
  return {
    conflict: (owner: Owner, id: string) => device.useAfterRefusals((db) => conflict(db, owner, id)),
    denied: (owner: Owner, decisionId: string) =>
      device.rememberRefusal({ ...owner, decisionId, reason: NO_ACCESS, since: new Date().toISOString() }),
    settle: (owner: Owner, prior: Conflict, next: Capture<FieldArtifact> | null, current: () => boolean) =>
      device.useAfterRefusals((db) =>
        inTransaction(db, async () => {
          const id = prior.draft.artifactId;
          const held = await conflict(db, owner, id);
          if (!held || JSON.stringify(held) !== JSON.stringify(prior) || !current())
            throw new Error('Decision changed');
          if (held.stoppedDraft) await forget(db, id);
          // The visit's prerequisite is this row. It disappears or changes hands in this transaction.
          await db.run(`DELETE FROM customer_decisions WHERE ${MINE} AND operation_id=?`, [
            ...key(owner, id),
            held.operationId,
          ]);
          if (next) {
            if (
              next.draft.artifactId !== id ||
              next.draft.revisionId === held.draft.revisionId ||
              next.draft.decision !== null ||
              next.payload.revisionId !== next.draft.revisionId ||
              next.payload.artifactId !== id ||
              next.payload.recorderId !== owner.userId
            )
              throw new Error('Wrong revision');
            await freeze(db, owner, held.jobId, next, 'draft_accepted');
          }
          if (!current()) throw new Error('Session ended');
        }),
      ),
    status: (owner: Owner, id: string) => device.useAfterRefusals((db) => pending(db, owner, id)),
    save: (owner: Owner, capture: Capture, current: () => boolean, hasFiles: HasPhotoFiles) =>
      device.useAfterRefusals((db) =>
        inTransaction(db, async () => {
          const { draft, changedAt } = capture;
          const report = (await readReports(db, owner)).find((row) => row.reportId === draft.artifactId);
          if (
            !report ||
            report.changedAt !== changedAt ||
            JSON.stringify(signableDraft(report, owner.userId, false)) !== JSON.stringify(draft) ||
            !(await hasFiles(report.photos))
          )
            throw new Error('Preview changed');
          await db.run(`UPDATE reports SET state='ready', since=? WHERE ${MINE} AND state='draft'`, [
            capture.capturedAt,
            ...key(owner, draft.artifactId),
          ]);
          if (!(await db.first('SELECT 1 WHERE changes()=1'))) throw new Error('Report unavailable');
          await freeze(db, owner, draft.jobId, capture, 'local');
          if (!current()) throw new Error('Preview ended');
        }),
      ),
    /** Only after confirmation for this exact decision. Dropping the row removes the ink as well. */
    reopen: (owner: Owner, id: string, operationId: string, revisionId: string, current: () => boolean) =>
      device.useAfterRefusals((db) =>
        inTransaction(db, async () => {
          const held = await pending(db, owner, id);
          if (
            held?.operationId !== operationId ||
            held.edit !== 'discard_and_renew' ||
            !isUuid(revisionId) ||
            held.revisionId.toLowerCase() === revisionId.toLowerCase()
          )
            throw new Error('Cannot change this revision');
          const now = new Date().toISOString();
          await db.run(
            `UPDATE reports SET form=json_set(form,'$.revisionId',?), state='draft', reason=NULL, since=?, changed_at=?
           WHERE ${MINE} AND state IN ('ready','stopped') AND json_extract(form,'$.revisionId')=?`,
            [revisionId, now, now, ...key(owner, id), held.revisionId],
          );
          if (!(await db.first('SELECT 1 WHERE changes()=1'))) throw new Error('Report unavailable');
          await db.run(`DELETE FROM customer_decisions WHERE ${MINE} AND operation_id=?`, [
            ...key(owner, id),
            operationId,
          ]);
          if (!current()) throw new Error('Session ended');
        }),
      ),
  };
}

const sealed = z.object({ draft_operation_id: z.string(), draft: z.string(), changed_at: z.string() });

/** In the report attachment transaction. Never substitute a newly normalized draft for the preview. */
export async function sealDecisionDraft(db: Database, owner: Owner, report: StoredReport) {
  const mine = key(owner, report.reportId);
  const row = sealed
    .nullable()
    .parse(
      await db.first(
        `SELECT draft_operation_id, draft, changed_at FROM customer_decisions WHERE ${MINE}`,
        mine,
      ),
    );
  if (!row) throw new Error('Missing decision');
  const draft = workArtifactDraftSchema.parse(JSON.parse(row.draft));
  const links = report.photos.map(({ linkId, documentId }) => ({ linkId, documentId }));
  if (
    row.changed_at !== report.changedAt ||
    draft.artifactId !== report.reportId ||
    draft.jobId !== report.jobId ||
    draft.authorId !== owner.userId ||
    draft.revisionId !== report.form?.revisionId ||
    row.draft !== JSON.stringify(draft) ||
    JSON.stringify(links) !== JSON.stringify(draft.photos)
  )
    throw new Error('Frozen report changed');
  await db.run(
    `UPDATE customer_decisions SET progress='draft_sealed' WHERE ${MINE} AND progress='local' AND lost_at IS NULL`,
    mine,
  );
  if (!(await db.first('SELECT 1 WHERE changes()=1'))) throw new Error('Decision unavailable');
  return { operationId: row.draft_operation_id, payload: draft };
}

export async function settleDecisionDraft(
  db: Database,
  owner: Owner,
  reportId: string,
  operationId: string,
  answer: OperationAnswer,
) {
  const updated = await db.first(
    `UPDATE customer_decisions SET progress=? WHERE ${MINE} AND draft_operation_id=? AND progress='draft_sealed'
     RETURNING operation_id`,
    [draftProgress(answer), ...key(owner, reportId), operationId],
  );
  return z.object({ operation_id: z.string() }).nullable().parse(updated)?.operation_id;
}

/** Also covers decisions whose report has already left the phone. */
export async function forgetLostDecisions(db: Database, now: Date) {
  const lost = z
    .array(z.object({ operation_id: z.string(), lost_at: z.string() }))
    .parse(
      await db.all('SELECT operation_id, lost_at FROM customer_decisions WHERE lost_at IS NOT NULL', []),
    );
  const expired = lost.filter((row) =>
    noAccessTimeOver({ refusal: { kind: 'no_access', at: row.lost_at } }, now),
  );
  for (const row of expired)
    await db.run('DELETE FROM customer_decisions WHERE operation_id=?', [row.operation_id]);
  return expired.length > 0;
}
