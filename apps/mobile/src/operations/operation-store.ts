import {
  DOCUMENT_REGISTER_KIND,
  JOB_VISIT_OUTCOME_KIND,
  MATERIAL_BOOKING_KIND,
  WORK_ARTIFACT_DRAFT_KIND,
} from '@werkflow/contracts/operations';
import { NO_ACCESS } from '@/store/refusals';
import type { WorkArtifactDraftReference } from '@werkflow/contracts/work-artifact-types';
import { z } from '@werkflow/contracts/zod';
import { maySendOutcome, type RetainedTaps } from '@/visit-outcome/prerequisites';
import { maySendOperation } from '@/reports/report-send';
import type { Owner } from '@/store/day-store';
import { inTransaction, type Database, type DeviceStore } from '@/store/device-store';

/** What the person made on the phone. It never changes between sends, so the server records it once. */
type NewOperation = { operationId: string; kind: string; capturedAt: string; payload: unknown };
/** `waiting` goes out by itself. `refused` stays until its person decides. */
export type StoredOperation = NewOperation & { state: string };

/** The server's word on one operation. */
export type OperationVerdict = {
  outcome: string;
  code: string;
  /** What a report draft names and the server does not hold. */
  reference?: WorkArtifactDraftReference | undefined;
  /** What keeps the job of a visit reported as done from completing. */
  gates?: readonly string[] | undefined;
};
/** What the word means for the phone: the server has it, it goes again, or it needs its person. */
export type OperationAnswer = OperationVerdict & { means: 'done' | 'waiting' | 'refused' };

/**
 * What else changes with an answer, in the same transaction. `drop` takes a refused or waiting operation
 * off the phone, because whoever made it keeps the work and makes the operation anew.
 * A returned notification drops the operation and runs only after the transaction commits.
 */
export type AnswerRule = (
  database: Database,
  owner: Owner,
  operation: StoredOperation,
  answer: OperationAnswer,
) => Promise<'keep' | 'drop' | (() => void)>;

const rowsSchema = z.array(
  z
    .object({
      operation_id: z.string(),
      kind: z.string(),
      captured_at: z.string(),
      payload: z.string(),
      state: z.string(),
    })
    .transform((row) => ({
      operationId: row.operation_id,
      kind: row.kind,
      capturedAt: row.captured_at,
      payload: row.payload,
      state: row.state,
    })),
);

/** Puts an operation into the box, inside the transaction that changes the work it stands for. */
export const addOperation = (
  database: Database,
  { userId, organizationId }: Owner,
  { operationId, kind, capturedAt, payload }: NewOperation,
): Promise<void> =>
  database.run(
    `INSERT INTO operations (operation_id, user_id, organization_id, kind, captured_at, payload, state)
     VALUES (?, ?, ?, ?, ?, ?, 'waiting') ON CONFLICT (operation_id) DO NOTHING`,
    [operationId, userId, organizationId, kind, capturedAt, JSON.stringify(payload)],
  );

/** Every unsent operation that is not time. They are work, not a cache: no wipe names them. */
export function createOperationStore(device: DeviceStore, retainedTaps?: RetainedTaps) {
  return {
    /** What `owner` has in the box, in the order it was made. */
    read: ({ userId, organizationId }: Owner): Promise<StoredOperation[]> =>
      device.useAfterRefusals(async (database) =>
        rowsSchema
          .parse(
            await database.all(
              `SELECT operation_id, kind, captured_at, payload, state FROM operations
               WHERE user_id = ? AND organization_id = ? ORDER BY position`,
              [userId, organizationId],
            ),
          )
          .map((row): StoredOperation => {
            const payload: unknown = JSON.parse(row.payload);
            return { ...row, payload };
          }),
      ),
    maySend: (owner: Owner, operation: StoredOperation) =>
      operation.kind === JOB_VISIT_OUTCOME_KIND
        ? device.useAfterRefusals((database) =>
            maySendOutcome(database, owner, operation.operationId, retainedTaps),
          )
        : maySendOperation(device, owner, operation),
    /** Applies the server's answer to one operation of `owner`, with what `rule` changes beside it. */
    settle: (
      owner: Owner,
      operation: StoredOperation,
      answer: OperationAnswer,
      rule: AnswerRule | undefined,
      onSettled: () => void,
    ): Promise<void> =>
      device
        .use(async (database) => {
          let notify: (() => void) | undefined;
          await inTransaction(database, async () => {
            const wish = await rule?.(database, owner, operation, answer);
            if (typeof wish === 'function') notify = wish;
            const key = [operation.operationId, owner.userId, owner.organizationId];
            const where = 'WHERE operation_id = ? AND user_id = ? AND organization_id = ?';
            if (answer.means === 'done' || wish === 'drop' || notify)
              await database.run(`DELETE FROM operations ${where}`, key);
            else
              await database.run(`UPDATE operations SET state = ?, answer = ? ${where}`, [
                answer.means,
                JSON.stringify({ outcome: answer.outcome, code: answer.code }),
                ...key,
              ]);
          });
          notify?.();
        })
        .then(onSettled, async (error: unknown) => {
          if (operation.kind === JOB_VISIT_OUTCOME_KIND && answer.means === 'refused')
            await device.rememberRefusal(
              {
                ...owner,
                outcomeId: operation.operationId,
                code: answer.code,
                gates: [...(answer.gates ?? [])],
                since: new Date().toISOString(),
              },
              onSettled,
            );
          else if (operation.kind === MATERIAL_BOOKING_KIND && answer.means === 'refused')
            await device.rememberRefusal(
              { ...owner, bookingId: operation.operationId, code: answer.code },
              onSettled,
            );
          else if (
            operation.kind === WORK_ARTIFACT_DRAFT_KIND &&
            answer.means === 'refused' &&
            answer.code === NO_ACCESS
          )
            await device.rememberRefusal(
              { ...owner, draftOperationId: operation.operationId, since: new Date().toISOString() },
              onSettled,
            );
          else if (
            operation.kind === DOCUMENT_REGISTER_KIND &&
            answer.means === 'refused' &&
            answer.code === NO_ACCESS
          )
            await device.revokeReports(owner, operation.operationId);
          else throw error;
        }),
  };
}

export type OperationStore = ReturnType<typeof createOperationStore>;
