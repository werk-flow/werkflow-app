import { schedulePhotoCleanup } from '@/photos/photo-store';
import { NO_ACCESS } from '@/store/refusals';
import { WORK_ARTIFACT_DRAFT_KIND } from '@werkflow/contracts/operations';
import { z } from '@werkflow/contracts/zod';
import { isPastUnsentLimit, noAccessTimeOver } from '@werkflow/domain/draft-limits';
import { addOperation, type AnswerRule } from '@/operations/operation-store';
import { readForm } from '@/reports/report-send';
import { reportDraft, type ReportForm } from '@/reports/report-form';
import type { Owner } from '@/store/day-store';
import { inTransaction, type Database, type DeviceStore } from '@/store/device-store';

/**
 * Where a report stands:
 * - `draft`: its person writes it. It and its photos stay on the phone.
 * - `ready`: its person saved it, so its photos go and then the report.
 * - `sent`: it lies in the box, and the server may hold it. Nothing changes it before the answer.
 * - `stopped`: it needs its person. `reason` says why.
 */
type ReportState = 'draft' | 'ready' | 'sent' | 'stopped';
/** The reasons the phone gives itself, beside the server's codes. */
export const PAST_LIMIT = 'past_limit';
export const REFERENCE_GONE = 'reference_gone';
/** The person lost the job: the report is never sent again. */
export { NO_ACCESS };

export type ReportPhoto = {
  documentId: string;
  linkId: string;
  fileName: string;
  state: string;
  reason: string | null;
};
export type StoredReport = {
  reportId: string;
  jobId: string;
  /** Null when a newer version of the app wrote it and this one cannot read it. */
  form: ReportForm | null;
  state: string;
  reason: string | null;
  since: string;
  changedAt: string;
  photos: readonly ReportPhoto[];
};

const reportRows = z.array(
  z.object({
    report_id: z.string(),
    job_id: z.string(),
    form: z.string(),
    state: z.string(),
    reason: z.string().nullable(),
    since: z.string(),
    changed_at: z.string(),
  }),
);
const photoRows = z.array(
  z
    .object({
      report_id: z.string(),
      document_id: z.string(),
      link_id: z.string(),
      file_name: z.string(),
      state: z.string(),
      reason: z.string().nullable(),
    })
    .transform((row) => ({
      reportId: row.report_id,
      documentId: row.document_id,
      linkId: row.link_id,
      fileName: row.file_name,
      state: row.state,
      reason: row.reason,
    })),
);
const goneSchema = z.array(z.object({ report_id: z.string(), since: z.string() }));
const draftIdSchema = z.object({ artifactId: z.string() });

const MINE = 'report_id = ? AND user_id = ? AND organization_id = ?';
const keyOf = (id: string, { userId, organizationId }: Owner): string[] => [id, userId, organizationId];

async function readReports(database: Database, { userId, organizationId }: Owner): Promise<StoredReport[]> {
  const mine = [userId, organizationId];
  const photos = photoRows.parse(
    await database.all(
      `SELECT report_id, document_id, link_id, file_name, state, reason FROM photos
       WHERE user_id = ? AND organization_id = ? AND report_id IS NOT NULL ORDER BY position`,
      mine,
    ),
  );
  const rows = reportRows.parse(
    await database.all(
      `SELECT report_id, job_id, form, state, reason, since, changed_at FROM reports
       WHERE user_id = ? AND organization_id = ? ORDER BY position`,
      mine,
    ),
  );
  return rows.map((row) => {
    return {
      reportId: row.report_id,
      jobId: row.job_id,
      form: readForm(row.form),
      state: row.state,
      reason: row.state === 'sent' && isPastUnsentLimit({ updatedAt: row.since }) ? PAST_LIMIT : row.reason,
      since: row.since,
      changedAt: row.changed_at,
      photos: photos.filter(({ reportId }) => reportId === row.report_id),
    };
  });
}

/** What its person may still change: not one in the box before its answer, nor one whose job they lost. */
const FREE = `state <> 'sent' AND reason IS NOT '${NO_ACCESS}'`;

/** Moves a report that is `FREE`, or one `from` another state. */
const move = (
  database: Database,
  owner: Owner,
  id: string,
  state: ReportState,
  reason = '',
  from = FREE,
): Promise<void> =>
  database.run(`UPDATE reports SET state = ?, reason = NULLIF(?, ''), since = ? WHERE ${MINE} AND ${from}`, [
    state,
    reason,
    new Date().toISOString(),
    ...keyOf(id, owner),
  ]);

/** Forgets a report with its photos and their registrations. The next clean-up deletes the files. */
async function forget(database: Database, id: string): Promise<void> {
  await database.run(
    'DELETE FROM operations WHERE operation_id IN (SELECT document_id FROM photos WHERE report_id = ?)',
    [id],
  );
  await database.run("DELETE FROM operations WHERE kind = ? AND json_extract(payload, '$.artifactId') = ?", [
    WORK_ARTIFACT_DRAFT_KIND,
    id,
  ]);
  await database.run('DELETE FROM photos WHERE report_id = ?', [id]);
  await database.run('DELETE FROM reports WHERE report_id = ?', [id]);
}

/**
 * What the server's answer changes. A refusal says that the server holds nothing of the report, so its
 * person may change it again. A reference the server does not hold leaves the form: no field shows it.
 */
export const reportAnswered: AnswerRule = async (database, owner, operation, answer) => {
  if (answer.means === 'waiting') return 'keep';
  const { artifactId } = draftIdSchema.parse(operation.payload);
  if (answer.means === 'done') {
    await forget(database, artifactId);
    return 'drop';
  }
  const report = (await readReports(database, owner)).find(({ reportId }) => reportId === artifactId);
  const dead = answer.reference;
  if (dead && report?.form) {
    const texts = Object.fromEntries(Object.entries(report.form.texts).filter(([key]) => key !== dead));
    await database.run(`UPDATE reports SET form = ? WHERE ${MINE}`, [
      JSON.stringify({ ...report.form, texts }),
      ...keyOf(artifactId, owner),
    ]);
  }
  await move(database, owner, artifactId, 'stopped', dead ? REFERENCE_GONE : answer.code, "state = 'sent'");
  return 'drop';
};

export class ReportUnavailable extends Error {}

/** The reports on the phone. They are work, not a cache: no wipe names them, and each stays its person's. */
export function createReportStore(device: DeviceStore) {
  const changing = (work: (database: Database) => Promise<void>): Promise<void> =>
    device.useAfterRefusals((database) => inTransaction(database, () => work(database)));

  return {
    read: (owner: Owner): Promise<StoredReport[]> =>
      device.useAfterRefusals((database) => readReports(database, owner)),
    /** An older app may have left more than one claim on Android's single pending result. */
    canRecover: (owner: Owner, id: string) =>
      device.useAfterRefusals(async (database) =>
        Boolean(
          await database.first(
            `WITH claims AS (SELECT * FROM reports WHERE json_valid(form) AND json_extract(form, '$.picking') = 1)
         SELECT 1 FROM claims WHERE ${MINE} AND state='draft' AND (SELECT count(*) FROM claims) = 1`,
            keyOf(id, owner),
          ),
        ),
      ),
    onDiscard: device.onDiscard,
    /** An explicit resend or reopening since the expiry read wins. */
    expire: (owner: Owner, id: string, since: string) =>
      changing((db) =>
        db.run(
          `UPDATE reports SET state = 'stopped', reason = ?, since = ? WHERE ${MINE} AND state='ready' AND since=?`,
          [PAST_LIMIT, new Date().toISOString(), ...keyOf(id, owner), since],
        ),
      ),
    /** Keeps what the person wrote, as a draft. The first change of a new report makes its row. */
    write: (
      owner: Owner,
      { reportId, jobId, form }: Pick<StoredReport, 'reportId' | 'jobId' | 'form'>,
      current?: () => boolean,
    ) =>
      changing(async (database) => {
        if (current && !current()) throw new ReportUnavailable('Report already removed');
        // Android has one pending picker result for the entire app, also across handovers.
        if (form?.picking)
          await database.run(
            `UPDATE reports SET form = json_remove(form, '$.picking')
           WHERE report_id <> ? AND json_valid(form) AND json_extract(form, '$.picking') = 1`,
            [reportId],
          );
        const now = new Date().toISOString();
        await database.run(
          `INSERT INTO reports (report_id, user_id, organization_id, job_id, form, state, since, changed_at)
           VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)
           ON CONFLICT (report_id) DO UPDATE
           SET form = excluded.form, state = 'draft', reason = NULL, since = excluded.since, changed_at = excluded.changed_at
           WHERE user_id = excluded.user_id AND organization_id = excluded.organization_id AND ${FREE}`,
          [reportId, owner.userId, owner.organizationId, jobId, JSON.stringify(form), now, now],
        );
        if (!(await database.first('SELECT 1 WHERE changes() = 1')))
          throw new ReportUnavailable('Report is no longer editable');
      }),
    /** Its person wants to change it: it and its photos stay until it is saved again. */
    async open(owner: Owner, id: string): Promise<StoredReport[]> {
      let reports: StoredReport[] = [];
      await changing(async (database) => {
        await move(database, owner, id, 'draft');
        reports = await readReports(database, owner);
        const opened = reports.find((report) => report.reportId === id);
        if (!opened?.form || opened.state !== 'draft') throw new Error('Report unavailable');
      });
      return reports;
    },
    /** Its person saved it, or sends it again: it goes, and so does each photo that stopped. */
    release: (owner: Owner, id: string, snapshot?: ReportForm): Promise<void> =>
      changing(async (database) => {
        const report = (await readReports(database, owner)).find((row) => row.reportId === id);
        if (!report?.form || report.reason === NO_ACCESS || (!snapshot && report.state === 'draft'))
          throw new Error('Report unavailable');
        if (
          snapshot &&
          !(await database.first(`SELECT 1 FROM reports WHERE ${MINE} AND state = 'draft' AND form = ?`, [
            ...keyOf(id, owner),
            JSON.stringify(snapshot),
          ]))
        )
          throw new Error('Report changed while saving');
        // Replay the original envelope. It may have reached the server already.
        if (report.state === 'sent') return move(database, owner, id, 'sent', '', "state = 'sent'");
        await move(database, owner, id, 'ready');
        await database.run(
          `UPDATE photos SET state = 'uploading', reason = NULL WHERE ${MINE} AND state = 'stopped'`,
          keyOf(id, owner),
        );
      }),
    stop: (owner: Owner, id: string, reason: string): Promise<void> =>
      device.useAfterRefusals((database) => move(database, owner, id, 'stopped', reason)),
    queueSourceCleanup: (sources: readonly string[]) =>
      changing(async (database) => {
        for (const source of sources) await schedulePhotoCleanup(database, source);
      }),
    /** Deletes a report its person gives up. One that lies in the box stays: the server may hold it. */
    remove: (owner: Owner, id: string, sources: readonly string[] = []): Promise<void> =>
      changing(async (database) => {
        const report = (await readReports(database, owner)).find(({ reportId }) => reportId === id);
        if (!report || (report.state === 'sent' && report.form)) throw new Error('Report cannot be deleted');
        for (const source of sources) await schedulePhotoCleanup(database, source);
        await forget(database, id);
      }),
    /**
     * Puts a saved report into the box, once the server has each of its photos. The step reads the report
     * anew: its person may have opened it since. Answers whether it lies there.
     */
    async attach(owner: Owner, id: string, operationId: string, current: () => boolean): Promise<boolean> {
      let attached = false;
      await changing(async (database) => {
        const report = (await readReports(database, owner)).find(({ reportId }) => reportId === id);
        if (report?.state !== 'ready' || !report.photos.every(({ state }) => state === 'registered')) return;
        const draft =
          report.form &&
          reportDraft(
            {
              reportId: report.reportId,
              jobId: report.jobId,
              form: report.form,
              changedAt: report.changedAt,
            },
            owner.userId,
            report.photos.map(({ linkId, documentId }) => ({ linkId, documentId })),
          );
        if (!draft) return move(database, owner, id, 'stopped', 'invalid');
        if (!current() || isPastUnsentLimit({ updatedAt: report.since })) return;
        await database.run(`UPDATE reports SET state = 'sent' WHERE ${MINE}`, keyOf(id, owner));
        await addOperation(database, owner, {
          operationId,
          kind: WORK_ARTIFACT_DRAFT_KIND,
          capturedAt: report.changedAt,
          payload: draft,
        });
        attached = true;
      });
      return attached;
    },
    revoke: device.revokeReports,
    /** Deletes what the server refused for lost access once its time is over, whoever uses the phone. */
    async forgetLost(now: Date, sourcesFor: (id: string) => readonly string[]): Promise<string[]> {
      const expired: string[] = [];
      await changing(async (database) => {
        const rows = goneSchema.parse(
          await database.all(`SELECT report_id, since FROM reports WHERE state = 'stopped' AND reason = ?`, [
            NO_ACCESS,
          ]),
        );
        for (const { report_id: id, since } of rows)
          if (noAccessTimeOver({ refusal: { kind: 'no_access', at: since } }, now)) {
            for (const source of sourcesFor(id)) await schedulePhotoCleanup(database, source);
            await forget(database, id);
            expired.push(id);
          }
      });
      return expired;
    },
  };
}

export type ReportStore = ReturnType<typeof createReportStore>;
