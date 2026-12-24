import { JOB_VISIT_OUTCOME_KIND } from '@werkflow/contracts/operations';
import { jobVisitOutcomePayloadSchema, type JobVisitOutcomePayload } from '@werkflow/contracts/visit-outcome';
import { z } from '@werkflow/contracts/zod';
import { noAccessTimeOver } from '@werkflow/domain/draft-limits';
import { addOperation, type AnswerRule } from '@/operations/operation-store';
import type { WorkKind } from '@/outbox/unsent-work';
import type { Owner } from '@/store/day-store';
import { inTransaction, type Database, type DeviceStore } from '@/store/device-store';

/**
 * Where the report of a visit stands:
 * - `saved`: the phone holds it, and it waits until nothing of the job is unsent before it.
 * - `sent`: it lies in the box, and the server may hold it. Nothing changes it before the answer.
 * - `stopped`: it needs its person. `reason` is the server's code.
 */
type OutcomeState = 'saved' | 'sent' | 'stopped';
/** The person lost the job: the report is never sent again. */
export const NO_ACCESS = 'forbidden';

/** One report. Its id and time belong to the press, so saving it again makes no second one. */
export type NewOutcome = {
  readonly owner: Owner;
  readonly operationId: string;
  readonly capturedAt: string;
  readonly report: JobVisitOutcomePayload;
};
/** The kinds of work that go before a report. */
const BEFORE = ['time', 'reports', 'photos', 'material'] as const satisfies readonly WorkKind[];
/** What the report waits for. A `stopped` part goes no further without its person. */
type Ahead = { what: (typeof BEFORE)[number]; stopped: boolean };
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
const aheadSchema = z.array(z.object({ what: z.enum(BEFORE), unsent: z.number(), stopped: z.number() }));
const gatesSchema = z.array(z.string()).catch([]);
const lostSchema = z.array(z.object({ operation_id: z.string(), since: z.string() }));

/**
 * What goes before the report of a job (?3), by the place the phone keeps that kind of work in. All time
 * counts, because the time events are one chain. A draft of an Arbeitsnachweis and its photos do not: it
 * goes only once its person saves it, and the server takes one after the job is done too.
 */
const PLACES: Record<Exclude<WorkKind, 'outcomes'>, { from: string; stopped: string }> = {
  time: { from: 'time_events WHERE TRUE', stopped: 'FALSE' },
  reports: { from: "reports WHERE lower(job_id) = ?3 AND state <> 'draft'", stopped: "state = 'stopped'" },
  photos: {
    from: `photos WHERE lower(job_id) = ?3 AND state <> 'registered' AND NOT EXISTS
      (SELECT 1 FROM reports WHERE reports.report_id = photos.report_id AND reports.state = 'draft')`,
    stopped: "state = 'stopped'",
  },
  material: {
    from: "material_bookings WHERE lower(json_extract(booking, '$.jobId')) = ?3 AND state <> 'recorded'",
    stopped: "state = 'refused'",
  },
};
const AHEAD = Object.entries(PLACES)
  .map(
    ([what, { from, stopped }]) =>
      `SELECT '${what}' AS what, count(*) AS unsent, count(*) FILTER (WHERE ${stopped}) AS stopped
       FROM ${from} AND user_id = ?1 AND organization_id = ?2`,
  )
  .join(' UNION ALL ');

/** The first thing before a report that goes no further without its person. `timeStopped`: the first time event did. */
export const stopBefore = (
  { ahead }: Pick<StoredOutcome, 'ahead'>,
  timeStopped: boolean,
): Ahead | undefined => ahead.find(({ what, stopped }) => stopped || (what === 'time' && timeStopped));

const readAhead = async (
  database: Database,
  { userId, organizationId }: Owner,
  jobId: string,
): Promise<Ahead[]> =>
  aheadSchema
    .parse(await database.all(AHEAD, [userId, organizationId, jobId.toLowerCase()]))
    .filter(({ unsent }) => unsent > 0)
    .map(({ what, stopped }) => ({ what, stopped: stopped > 0 }));

async function readOutcomes(database: Database, owner: Owner): Promise<StoredOutcome[]> {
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
      ahead: row.state === 'saved' ? await readAhead(database, owner, row.job_id) : [],
    });
  }
  return outcomes;
}

const MINE = 'operation_id = ? AND user_id = ? AND organization_id = ?';
const keyOf = (id: string, { userId, organizationId }: Owner): string[] => [id, userId, organizationId];

const move = (
  database: Database,
  owner: Owner,
  id: string,
  state: OutcomeState,
  { reason = '', gates = [] }: { reason?: string; gates?: readonly string[] | undefined } = {},
): Promise<void> =>
  database.run(
    `UPDATE visit_outcomes SET state = ?, reason = NULLIF(?, ''), gates = ?, since = ? WHERE ${MINE}`,
    [state, reason, JSON.stringify(gates), new Date().toISOString(), ...keyOf(id, owner)],
  );

/**
 * What the server's answer changes. A refusal goes to the report and not to the box: the server recorded
 * nothing, so its person may send the same one again, change it or delete it.
 */
export const outcomeAnswered: AnswerRule = async (database, owner, { operationId }, answer) => {
  if (answer.means === 'waiting') return 'keep';
  if (answer.means === 'done')
    await database.run(`DELETE FROM visit_outcomes WHERE ${MINE}`, keyOf(operationId, owner));
  else await move(database, owner, operationId, 'stopped', { reason: answer.code, gates: answer.gates });
  return 'drop';
};

/** The reports of visits on the phone. They are work, not a cache: no wipe names them, and each stays its person's. */
export function createOutcomeStore(device: DeviceStore) {
  const changing = <T>(work: (database: Database) => Promise<T>): Promise<T> =>
    device.use(async (database) => {
      const done: T[] = [];
      await inTransaction(database, async () => void done.push(await work(database)));
      const [result] = done;
      if (result === undefined) throw new Error('A finished transaction has a result.');
      return result;
    });
  const find = async (database: Database, owner: Owner, id: string): Promise<StoredOutcome | undefined> =>
    (await readOutcomes(database, owner)).find(({ operationId }) => operationId === id);

  return {
    read: (owner: Owner): Promise<StoredOutcome[]> => device.use((database) => readOutcomes(database, owner)),
    /**
     * Keeps a report in place of `replaces`, the one its person saw; null when there was none. Answers
     * whether the phone holds it now: another report of the job, or one the server may hold, stays, and
     * one that arrived meanwhile is not followed by its change.
     */
    save: ({ owner, operationId, capturedAt, report }: NewOutcome, replaces: string | null) =>
      changing(async (database) => {
        const held = (await readOutcomes(database, owner)).find(({ jobId }) => jobId === report.jobId);
        if (held?.operationId === operationId) return true;
        if ((held?.operationId ?? null) !== replaces) return false;
        if (held?.state === 'sent' || held?.reason === NO_ACCESS) return false;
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
    remove: (owner: Owner, id: string): Promise<void> =>
      device.use((database) =>
        database.run(`DELETE FROM visit_outcomes WHERE ${MINE} AND state <> 'sent'`, keyOf(id, owner)),
      ),
    /**
     * Puts a saved report into the box once nothing goes before it. The step looks anew: something may
     * have been made since. Answers whether it lies there.
     */
    attach: (owner: Owner, id: string): Promise<boolean> =>
      changing(async (database) => {
        const held = await find(database, owner, id);
        if (held?.state !== 'saved' || !held.report || held.ahead.length > 0) return false;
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
    forgetLost: (now: Date): Promise<void> =>
      device.use(async (database) => {
        const rows = lostSchema.parse(
          await database.all(
            `SELECT operation_id, since FROM visit_outcomes WHERE state = 'stopped' AND reason = ?`,
            [NO_ACCESS],
          ),
        );
        for (const { operation_id: id, since } of rows)
          if (noAccessTimeOver({ refusal: { kind: 'no_access', at: since } }, now))
            await database.run('DELETE FROM visit_outcomes WHERE operation_id = ?', [id]);
      }),
  };
}

export type OutcomeStore = ReturnType<typeof createOutcomeStore>;
