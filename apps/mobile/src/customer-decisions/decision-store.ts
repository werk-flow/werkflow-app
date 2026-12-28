import { isUuid } from '@werkflow/contracts/uuid';
import type { WorkArtifactDraftInput } from '@werkflow/contracts/work-artifact-draft';
import { z } from '@werkflow/contracts/zod';
import { isPastUnsentLimit, noAccessTimeOver } from '@werkflow/domain/draft-limits';
import { decisionEdit, draftProgress, signableDraft, type decisionPayload } from '@/customer-decisions/rules';
import type { OperationAnswer } from '@/operations/operation-store';
import type { StoredReport } from '@/reports/report-store';
import type { Owner } from '@/store/day-store';
import { inTransaction, type Database, type DeviceStore } from '@/store/device-store';

export type HasPhotoFiles = (photos: StoredReport['photos']) => Promise<boolean>;

export type Capture = {
  draft: WorkArtifactDraftInput;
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
const status = z.object({
  operation_id: z.string(),
  revision_id: z.string(),
  captured_at: z.string(),
  progress: z.string(),
  lost_at: z.string().nullable(),
});

async function pending(database: Database, owner: Owner, id: string) {
  const row = status
    .nullable()
    .parse(
      await database.first(
        `SELECT operation_id, revision_id, captured_at, progress, lost_at FROM customer_decisions WHERE ${MINE}`,
        key(owner, id),
      ),
    );
  return (
    row && {
      operationId: row.operation_id,
      revisionId: row.revision_id,
      progress: row.progress,
      edit: decisionEdit(row.progress, row.lost_at !== null),
      expired: isPastUnsentLimit({ updatedAt: row.captured_at }),
    }
  );
}

async function freeze(database: Database, owner: Owner, capture: Capture) {
  const { draft, draftOperationId, changedAt, wording, operationId, capturedAt, payload, png } = capture;
  await database.run(`UPDATE reports SET state='ready', since=? WHERE ${MINE} AND state='draft'`, [
    capturedAt,
    ...key(owner, draft.artifactId),
  ]);
  if (!(await database.first('SELECT 1 WHERE changes()=1'))) throw new Error('Report unavailable');
  await database.run(
    `INSERT INTO customer_decisions
     (user_id, organization_id, report_id, job_id, revision_id, draft_operation_id, changed_at,
      draft, wording, operation_id, captured_at, payload, png, progress)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULLIF(?, ''), 'local')`,
    [
      ...key(owner, draft.artifactId),
      draft.jobId,
      draft.revisionId,
      draftOperationId,
      changedAt,
      JSON.stringify(draft),
      wording,
      operationId,
      capturedAt,
      JSON.stringify(payload),
      png ?? '',
    ],
  );
}

/** Reads again under the write lock. A photo can change without changing the report's timestamp. */
export function createDecisionStore(
  device: DeviceStore,
  readReports: (database: Database, owner: Owner) => Promise<StoredReport[]>,
) {
  return {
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
          await freeze(db, owner, capture);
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
export async function sealDecisionDraft(
  db: Database,
  owner: Owner,
  draft: WorkArtifactDraftInput,
  changedAt: string,
) {
  const mine = key(owner, draft.artifactId);
  const row = sealed
    .nullable()
    .parse(
      await db.first(
        `SELECT draft_operation_id, draft, changed_at FROM customer_decisions WHERE ${MINE}`,
        mine,
      ),
    );
  if (!row) return null;
  if (row.changed_at !== changedAt || row.draft !== JSON.stringify(draft))
    throw new Error('Frozen report changed');
  await db.run(
    `UPDATE customer_decisions SET progress='draft_sealed' WHERE ${MINE} AND progress='local' AND lost_at IS NULL`,
    mine,
  );
  if (!(await db.first('SELECT 1 WHERE changes()=1'))) throw new Error('Decision unavailable');
  return row.draft_operation_id;
}

export async function settleDecisionDraft(
  db: Database,
  owner: Owner,
  reportId: string,
  operationId: string,
  answer: OperationAnswer,
) {
  await db.run(
    `UPDATE customer_decisions SET progress=? WHERE ${MINE} AND draft_operation_id=? AND progress='draft_sealed'`,
    [draftProgress(answer), ...key(owner, reportId), operationId],
  );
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
