import { DOCUMENT_REGISTER_KIND } from '@werkflow/contracts/operations';
import { z } from '@werkflow/contracts/zod';
import { addOperation, type AnswerRule } from '@/operations/operation-store';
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
  jobId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  takenAt: string;
};
export type StoredPhoto = NewPhoto & { state: string; reason: string | null };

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
    })),
);
const sources = z.array(z.object({ source: z.string() }));
const schedule = (database: Database, source: string): Promise<void> =>
  database.run('INSERT OR IGNORE INTO photo_cleanup (source) VALUES (?)', [source]);
const namesSchema = z.array(z.object({ document_id: z.string(), state: z.string() }));

const move = (
  database: Database,
  { userId, organizationId }: Owner,
  documentId: string,
  state: PhotoState,
  reason = '',
): Promise<void> =>
  database.run(
    "UPDATE photos SET state = ?, reason = NULLIF(?, '') WHERE document_id = ? AND user_id = ? AND organization_id = ?",
    [state, reason, documentId, userId, organizationId],
  );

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
    device.use((database) => move(database, owner, documentId, state, reason));

  return {
    /** The camera's cache file may outlive registration if a deletion fails or the app stops. */
    pendingSources: () =>
      device.use(async (database) =>
        sources.parse(await database.all('SELECT source FROM photo_cleanup', [])),
      ),
    discard: (source: string) => device.use((database) => schedule(database, source)),
    discarded: (source: string) =>
      device.use((database) => database.run('DELETE FROM photo_cleanup WHERE source = ?', [source])),
    /** Remember the original in the same transaction that takes responsibility for the clean copy. */
    add: ({ userId, organizationId }: Owner, photo: NewPhoto, source: string): Promise<void> =>
      device.use((database) =>
        inTransaction(database, async () => {
          await schedule(database, source);
          await database.run(
            `INSERT INTO photos (document_id, user_id, organization_id, job_id, file_name, content_type, size_bytes, taken_at, state)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'saved')`,
            [
              photo.documentId,
              userId,
              organizationId,
              photo.jobId,
              photo.fileName,
              photo.contentType,
              photo.sizeBytes,
              photo.takenAt,
            ],
          );
        }),
      ),
    /** The photos of `owner`, in the order they were taken. */
    read: ({ userId, organizationId }: Owner): Promise<StoredPhoto[]> =>
      device.use(async (database) =>
        rowsSchema.parse(
          await database.all(
            `SELECT document_id, job_id, file_name, content_type, size_bytes, taken_at, state, reason
             FROM photos WHERE user_id = ? AND organization_id = ? ORDER BY position`,
            [userId, organizationId],
          ),
        ),
      ),
    uploading: (owner: Owner, documentId: string): Promise<void> => change(owner, documentId, 'uploading'),
    registered: (owner: Owner, documentId: string): Promise<void> => change(owner, documentId, 'registered'),
    stop: (owner: Owner, documentId: string, reason: string): Promise<void> =>
      change(owner, documentId, 'stopped', reason),
    /**
     * Storage holds the bytes: the registration goes into the box in the same step. Its id is the photo's,
     * so a photo has one registration, and a later yes settles an earlier refusal on the server.
     */
    uploaded: (owner: Owner, { documentId, jobId, fileName, takenAt }: StoredPhoto): Promise<void> =>
      device.use((database) =>
        inTransaction(database, async () => {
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
    /** Forgets a photo the server has. Any other one stays, whoever asks. */
    forget: (documentId: string): Promise<void> =>
      device.use((database) =>
        database.run("DELETE FROM photos WHERE document_id = ? AND state = 'registered'", [documentId]),
      ),
  };
}

export type PhotoStore = ReturnType<typeof createPhotoStore>;
