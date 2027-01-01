import { NO_ACCESS, refusePhoto } from '@/store/refusals';
import { DOCUMENT_REGISTER_KIND } from '@werkflow/contracts/operations';
import { z } from '@werkflow/contracts/zod';
import { isPastUnsentLimit } from '@werkflow/domain/draft-limits';
import { addOperation, type AnswerRule } from '@/operations/operation-store';
import { WORK_ARTIFACT_DRAFT_PHOTO_LIMIT } from '@werkflow/contracts/work-artifact-types';
import { maySendPhoto } from '@/reports/report-send';
import type { Owner } from '@/store/day-store';
import { inTransaction, type Database, type DeviceStore } from '@/store/device-store';

/**
 * Where a photo stands. Each state is stored before the step it names:
 * - `saved`: the phone holds it, and no byte has left.
 * - `uploading`: bytes may have left, so the server is asked before anything else happens.
 * - `uploaded`: storage holds it, and its registration lies in the box.
 * - `registered`: the server has it. Only the phone's copy is left to delete.
 * - `stopped`: it needs its person. `reason` is the server's code, or `file_missing`.
 */
type PhotoState = 'saved' | 'uploading' | 'uploaded' | 'registered' | 'stopped';

export type NewPhoto = {
  documentId: string;
  /** The report it belongs to (src/reports), and the id under which the report names it. */
  reportId: string | null;
  linkId: string;
  jobId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  takenAt: string;
};
export type StoredPhoto = Omit<NewPhoto, 'reportId' | 'linkId'> & {
  state: string;
  reason: string | null;
  /** Its report does not go now: it is still being written, or waited too long. So the photo stays on the phone. */
  held: boolean;
};

const rowsSchema = z.array(
  z
    .object({
      document_id: z.string(),
      job_id: z.string(),
      file_name: z.string(),
      content_type: z.string(),
      size_bytes: z.number(),
      taken_at: z.string(),
      state: z.string(),
      reason: z.string().nullable(),
      report_state: z.string().nullable(),
      report_since: z.string().nullable(),
    })
    .transform((row) => ({
      documentId: row.document_id,
      jobId: row.job_id,
      fileName: row.file_name,
      contentType: row.content_type,
      sizeBytes: row.size_bytes,
      takenAt: row.taken_at,
      state: row.state,
      reason: row.reason,
      held:
        row.report_state !== null &&
        (row.report_state !== 'ready' || isPastUnsentLimit({ updatedAt: row.report_since ?? '' })),
    })),
);
const sources = z.array(z.object({ source: z.string() }));
export const schedulePhotoCleanup = (database: Database, source: string): Promise<void> =>
  database.run('INSERT OR IGNORE INTO photo_cleanup (source) VALUES (?)', [source]);
/** The report that can still take back what Android's camera or picker left. An older app may have left several claims. */
export const AWAITS_PICKER = `WITH claims AS (SELECT * FROM reports WHERE json_valid(form) AND json_extract(form, '$.picking') = 1)
  SELECT 1 FROM claims WHERE state = 'draft' AND (SELECT count(*) FROM claims) = 1`;
const namesSchema = z.array(z.object({ document_id: z.string(), state: z.string() }));

const move = async (
  database: Database,
  { userId, organizationId }: Owner,
  documentId: string,
  state: PhotoState,
  reason = '',
): Promise<void> => {
  if (reason === NO_ACCESS)
    return refusePhoto(database, userId, organizationId, documentId, new Date().toISOString());
  await database.run(
    "UPDATE photos SET state = ?, reason = NULLIF(?, '') WHERE document_id = ? AND user_id = ? AND organization_id = ?",
    [state, reason, documentId, userId, organizationId],
  );
};
const editable = `document_id = ? AND user_id = ? AND organization_id = ?
            AND (report_id IS NULL OR EXISTS (SELECT 1 FROM reports WHERE report_id = photos.report_id AND state <> 'sent' AND reason IS NOT ?))`;

const removable = `${editable} AND NOT EXISTS (SELECT 1 FROM customer_decisions WHERE report_id = photos.report_id)`;

/**
 * What the answer to a photo's registration changes. A refusal goes to the photo and not to the box: the
 * server then deletes the bytes, so another try starts with the upload.
 */
export const registrationAnswered: AnswerRule = async (database, owner, { operationId }, answer) => {
  if (answer.means === 'done') await move(database, owner, operationId, 'registered');
  else if (answer.means === 'refused') await move(database, owner, operationId, 'stopped', answer.code);
  else if (answer.code === 'upload_missing') await move(database, owner, operationId, 'uploading');
  else return 'keep';
  return 'drop';
};

/** The photos on the phone. They are work, not a cache: no wipe names them, and each stays its person's. */
export function createPhotoStore(device: DeviceStore) {
  const change = (owner: Owner, documentId: string, state: PhotoState, reason?: string): Promise<void> =>
    device.use((database) => inTransaction(database, () => move(database, owner, documentId, state, reason)));

  return {
    /** The camera's cache file may outlive registration if a deletion fails or the app stops. */
    pendingSources: () =>
      device.use(async (database) =>
        sources.parse(await database.all('SELECT source FROM photo_cleanup', [])),
      ),
    discard: (source: string) => device.use((database) => schedulePhotoCleanup(database, source)),
    discarded: (source: string) =>
      device.use((database) => database.run('DELETE FROM photo_cleanup WHERE source = ?', [source])),
    /** Whether anybody's report can still take back a picture. A refusal that waits is applied first. */
    awaitsPicker: () =>
      device.useAfterRefusals(async (database) => Boolean(await database.first(AWAITS_PICKER))),
    maySend: (owner: Owner, id: string) =>
      device.useAfterRefusals((database) => maySendPhoto(database, owner, id)),
    /** Remember the original in the same transaction that takes responsibility for the clean copy. */
    add: ({ userId, organizationId }: Owner, photo: NewPhoto, source: string): Promise<boolean> =>
      device.use(async (database) => {
        let added = false;
        await inTransaction(database, async () => {
          if (
            photo.reportId !== null &&
            !(await database.first(
              "SELECT 1 FROM reports WHERE report_id = ? AND user_id = ? AND organization_id = ? AND job_id = ? AND state = 'draft'",
              [photo.reportId, userId, organizationId, photo.jobId],
            ))
          )
            throw new Error('Photo no longer belongs to an open report');
          await schedulePhotoCleanup(database, source);
          if (
            photo.reportId &&
            (await database.first('SELECT 1 FROM photos WHERE report_id = ? LIMIT 1 OFFSET ?', [
              photo.reportId,
              WORK_ARTIFACT_DRAFT_PHOTO_LIMIT - 1,
            ]))
          )
            return;
          await database.run(
            `INSERT INTO photos (document_id, user_id, organization_id, report_id, link_id, job_id, file_name, content_type, size_bytes, taken_at, state)
           VALUES (?, ?, ?, NULLIF(?, ''), ?, ?, ?, ?, ?, ?, 'saved')`,
            [
              photo.documentId,
              userId,
              organizationId,
              photo.reportId ?? '',
              photo.linkId,
              photo.jobId,
              photo.fileName,
              photo.contentType,
              photo.sizeBytes,
              photo.takenAt,
            ],
          );
          added = true;
        });
        return added;
      }),
    /** The photos of `owner`, in the order they were taken. */
    read: ({ userId, organizationId }: Owner): Promise<StoredPhoto[]> =>
      device.use(async (database) =>
        rowsSchema.parse(
          await database.all(
            `SELECT document_id, photos.job_id, file_name, content_type, size_bytes, taken_at, photos.state,
               photos.reason, reports.state AS report_state, reports.since AS report_since
             FROM photos LEFT JOIN reports ON reports.report_id = photos.report_id
             WHERE photos.user_id = ? AND photos.organization_id = ? ORDER BY photos.position`,
            [userId, organizationId],
          ),
        ),
      ),
    uploading: (owner: Owner, documentId: string): Promise<void> => change(owner, documentId, 'uploading'),
    registered: (owner: Owner, documentId: string): Promise<void> => change(owner, documentId, 'registered'),
    stop: (owner: Owner, documentId: string, reason: string): Promise<void> =>
      reason === NO_ACCESS
        ? device.revokeReports(owner, documentId)
        : change(owner, documentId, 'stopped', reason),
    /**
     * Storage holds the bytes: the registration goes into the box in the same step. Its id is the photo's,
     * so a photo has one registration, and a later yes settles an earlier refusal on the server.
     */
    uploaded: (owner: Owner, { documentId, jobId, fileName, takenAt }: StoredPhoto): Promise<void> =>
      device.use((database) =>
        inTransaction(database, async () => {
          // Its person took it out during the transfer. Then nothing registers it.
          if (!(await database.first('SELECT 1 FROM photos WHERE document_id = ?', [documentId]))) return;
          await move(database, owner, documentId, 'uploaded');
          await addOperation(database, owner, {
            operationId: documentId,
            kind: DOCUMENT_REGISTER_KIND,
            capturedAt: takenAt,
            payload: { documentId, jobId, uploaderId: owner.userId, fileName },
          });
        }),
      ),
    /** The document ids and states of everybody's photos, for the clean-up. It names no person. */
    names: (): Promise<Map<string, string>> =>
      device.use(
        async (database) =>
          new Map(
            namesSchema
              .parse(await database.all('SELECT document_id, state FROM photos', []))
              .map(({ document_id: documentId, state }) => [documentId, state]),
          ),
      ),
    /** Forgets a photo the server has, unless a report still has to name it. Any other one stays, whoever asks. */
    forget: (documentId: string): Promise<void> =>
      device.use((database) =>
        database.run(
          `DELETE FROM photos WHERE document_id = ? AND state = 'registered'
           AND NOT EXISTS (SELECT 1 FROM reports WHERE report_id = photos.report_id)`,
          [documentId],
        ),
      ),
    /** Takes a photo out of its report, with its registration, unless the report lies in the box. */
    remove: (owner: Owner, documentId: string): Promise<void> =>
      device.useAfterRefusals((database) =>
        inTransaction(database, async () => {
          const mine = [documentId, owner.userId, owner.organizationId, NO_ACCESS];
          await database.run(
            `DELETE FROM operations WHERE operation_id IN (SELECT document_id FROM photos WHERE ${removable})`,
            mine,
          );
          await database.run(`DELETE FROM photos WHERE ${removable}`, mine);
          if (!(await database.first('SELECT 1 WHERE changes()=1')))
            throw new Error('Photo cannot be removed');
        }),
      ),
    /** Lets a photo that stopped go again. It asks the server first where it stands. */
    retry: (owner: Owner, documentId: string): Promise<void> =>
      device.useAfterRefusals(async (database) => {
        if (!(await maySendPhoto(database, owner, documentId))) throw new Error('Photo held by report');
        await database.run(
          `UPDATE photos SET state='uploading',reason=NULL WHERE ${editable} AND state='stopped' AND reason IS NOT 'file_missing'`,
          [documentId, owner.userId, owner.organizationId, NO_ACCESS],
        );
        if (!(await database.first('SELECT 1 WHERE changes()=1'))) throw new Error('Photo cannot be retried');
      }),
  };
}

export type PhotoStore = ReturnType<typeof createPhotoStore>;
