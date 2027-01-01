import { JOB_VISIT_OUTCOME_KIND } from '@werkflow/contracts/operations';
import { jobVisitOutcomePayloadSchema, type JobVisitOutcomePayload } from '@werkflow/contracts/visit-outcome';
import { z } from '@werkflow/contracts/zod';
import { noAccessTimeOver } from '@werkflow/domain/draft-limits';
import { addOperation, type AnswerRule } from '@/operations/operation-store';
import { readAhead, type Ahead, type RetainedTaps } from '@/visit-outcome/prerequisites';
import { NO_ACCESS, refuseOutcome } from '@/store/refusals';
import type { Owner } from '@/store/day-store';
import { inTransaction, type Database, type DeviceStore } from '@/store/device-store';

/**
 * Where the report of a visit stands:
 * - `saved`: the phone holds it, and it waits until nothing of the job is unsent before it.
 * - `sent`: it lies in the box, and the server may hold it. Nothing changes it before the answer.
 * - `recorded`: accepted, until a pack requested after the answer replaces it.
 * - `stopped`: it needs its person. `reason` is the server's code.
 */
type OutcomeState = 'saved' | 'sent' | 'recorded';

/** One report. Its id and time belong to the press, so saving it again makes no second one. */
export type NewOutcome = {
  readonly owner: Owner;
  /** The session's generation at the press. A lost membership voids it (session/losses.ts). */
  readonly openedIn?: number | undefined;
  readonly operationId: string;
  readonly capturedAt: string;
  readonly report: JobVisitOutcomePayload;
};
export type StoredOutcome = {
  jobId: string;
  operationId: string;
  capturedAt: string;
  /** Null when a newer version of the app wrote it and this one cannot read it. */
  report: JobVisitOutcomePayload | null;
  state: string;
  reason: string | null;
  gates: readonly string[];
  since: string;
  ahead: readonly Ahead[];
};

const rowsSchema = z.array(
  z.object({
    job_id: z.string(),
    operation_id: z.string(),
    captured_at: z.string(),
    payload: z.string(),
    state: z.string(),
    reason: z.string().nullable(),
    gates: z.string().nullable(),
    since: z.string(),
  }),
);
const gatesSchema = z.array(z.string()).catch([]);
const lostSchema = z.array(z.object({ operation_id: z.string(), since: z.string() }));

/** The first thing before a report that goes no further without its person. `timeStopped`: the first time event did. */
export const stopBefore = (
  { ahead }: Pick<StoredOutcome, 'ahead'>,
  timeStopped: boolean,
): Ahead | undefined => ahead.find(({ what, stopped }) => stopped || (what === 'time' && timeStopped));

async function readOutcomes(
  database: Database,
  owner: Owner,
  retainedTaps?: RetainedTaps,
): Promise<StoredOutcome[]> {
  const rows = rowsSchema.parse(
    await database.all(
      `SELECT job_id, operation_id, captured_at, payload, state, reason, gates, since FROM visit_outcomes
       WHERE user_id = ? AND organization_id = ? ORDER BY captured_at`,
      [owner.userId, owner.organizationId],
    ),
  );
  const outcomes: StoredOutcome[] = [];
  for (const row of rows) {
    const payload: unknown = JSON.parse(row.payload);
    const gates: unknown = JSON.parse(row.gates ?? '[]');
    outcomes.push({
      jobId: row.job_id,
      operationId: row.operation_id,
      capturedAt: row.captured_at,
      report: jobVisitOutcomePayloadSchema.safeParse(payload).data ?? null,
      state: row.state,
      reason: row.reason,
      gates: gatesSchema.parse(gates),
      since: row.since,
      ahead:
        row.state === 'saved' || row.state === 'sent'
          ? await readAhead(database, owner, row.job_id, retainedTaps)
          : [],
    });
  }
  return outcomes;
}

const MINE = 'operation_id = ? AND user_id = ? AND organization_id = ?';
const keyOf = (id: string, { userId, organizationId }: Owner): string[] => [id, userId, organizationId];

const move = (database: Database, owner: Owner, id: string, state: OutcomeState): Promise<void> =>
  database.run(`UPDATE visit_outcomes SET state = ?, reason = NULL, gates = NULL, since = ? WHERE ${MINE}`, [
    state,
    new Date().toISOString(),
    ...keyOf(id, owner),
  ]);

/**
 * What the server's answer changes. A refusal goes to the report and not to the box: the server recorded
 * nothing, so its person may send the same one again, change it or delete it.
 */
export const outcomeAnswered: AnswerRule = async (database, owner, { operationId }, answer) => {
  if (answer.means === 'waiting') return 'keep';
  if (answer.means === 'done') await move(database, owner, operationId, 'recorded');
  else
    await refuseOutcome(
      database,
      owner,
      operationId,
      answer.code,
      answer.gates ?? [],
      new Date().toISOString(),
    );
  return 'drop';
};

/** The reports of visits on the phone. Only accepted ones leave with the pack. */
export function createOutcomeStore(device: DeviceStore, retainedTaps?: RetainedTaps) {
  const changing = <T>(work: (database: Database) => Promise<T>): Promise<T> =>
    device.useAfterRefusals(async (database) => {
      const done: T[] = [];
      await inTransaction(database, async () => void done.push(await work(database)));
      const [result] = done;
      if (result === undefined) throw new Error('A finished transaction has a result.');
      return result;
    });
  const find = async (database: Database, owner: Owner, id: string): Promise<StoredOutcome | undefined> =>
    (await readOutcomes(database, owner, retainedTaps)).find(({ operationId }) => operationId === id);

  return {
    read: (owner: Owner): Promise<StoredOutcome[]> =>
      device.useAfterRefusals((database) => readOutcomes(database, owner, retainedTaps)),
    /**
     * Keeps a report in place of `replaces`, the one its person saw; null when there was none. Answers
     * whether the phone holds it now: another report of the job, or one the server may hold, stays, and
     * one that arrived meanwhile is not followed by its change.
     */
    save: ({ owner, operationId, capturedAt, report: input }: NewOutcome, replaces: string | null) =>
      changing(async (database) => {
        const report = jobVisitOutcomePayloadSchema.parse(input);
        const held = (await readOutcomes(database, owner, retainedTaps)).find(
          ({ jobId }) => jobId === report.jobId,
        );
        if (held?.operationId === operationId) return true;
        if ((held?.operationId ?? null) !== replaces) return false;
        if (held?.state === 'sent' || held?.state === 'recorded' || held?.reason === NO_ACCESS) return false;
        if (held)
          await database.run(`DELETE FROM visit_outcomes WHERE ${MINE}`, keyOf(held.operationId, owner));
        await database.run(
          `INSERT INTO visit_outcomes (user_id, organization_id, job_id, operation_id, captured_at, payload, state, since)
           VALUES (?, ?, ?, ?, ?, ?, 'saved', ?)`,
          [
            owner.userId,
            owner.organizationId,
            report.jobId,
            operationId,
            capturedAt,
            JSON.stringify(report),
            capturedAt,
          ],
        );
        return true;
      }),
    /** Its person sends a refused report again: the same one, under its id and time. */
    release: (owner: Owner, id: string): Promise<boolean> =>
      changing(async (database) => {
        const held = await find(database, owner, id);
        if (held?.state !== 'stopped' || held.reason === NO_ACCESS) return false;
        await move(database, owner, id, 'saved');
        return true;
      }),
    /** Deletes a report its person gives up. One that lies in the box stays: the server may hold it. */
    remove: (owner: Owner, id: string): Promise<boolean | 'sealed'> =>
      changing(async (database) => {
        const key = keyOf(id, owner);
        if (
          await database.first(
            `DELETE FROM visit_outcomes WHERE ${MINE} AND state IN ('saved','stopped') RETURNING operation_id`,
            key,
          )
        )
          return true;
        return (await database.first(
          `SELECT 1 FROM visit_outcomes WHERE ${MINE} AND state IN ('sent','recorded')`,
          key,
        ))
          ? 'sealed'
          : false;
      }),
    /**
     * Puts a saved report into the box once nothing goes before it. The step looks anew: something may
     * have been made since. Answers whether it lies there.
     */
    attach: (owner: Owner, id: string, current: () => boolean): Promise<boolean> =>
      changing(async (database) => {
        const held = await find(database, owner, id);
        if (!current() || held?.state !== 'saved' || !held.report || held.ahead.length > 0) return false;
        await move(database, owner, id, 'sent');
        await addOperation(database, owner, {
          operationId: id,
          kind: JOB_VISIT_OUTCOME_KIND,
          capturedAt: held.capturedAt,
          payload: held.report,
        });
        return true;
      }),
    /** Deletes what the server refused for lost access once its time is over, whoever uses the phone. */
    forgetLost: (now: Date): Promise<boolean> =>
      device.useAfterRefusals(async (database) => {
        const rows = lostSchema.parse(
          await database.all(
            `SELECT operation_id, since FROM visit_outcomes WHERE state = 'stopped' AND reason = ?`,
            [NO_ACCESS],
          ),
        );
        const expired = rows.filter(({ since }) =>
          noAccessTimeOver({ refusal: { kind: 'no_access', at: since } }, now),
        );
        for (const { operation_id: id } of expired)
          await database.run('DELETE FROM visit_outcomes WHERE operation_id = ?', [id]);
        return expired.length > 0;
      }),
  };
}

export type OutcomeStore = ReturnType<typeof createOutcomeStore>;
