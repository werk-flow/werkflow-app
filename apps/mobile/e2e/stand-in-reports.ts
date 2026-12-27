import {
  DOCUMENT_REGISTER_KIND,
  fieldSyncBatchSchema,
  fieldSyncEnvelopeSchema,
  WORK_ARTIFACT_DRAFT_KIND,
} from '@werkflow/contracts/operations';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import {
  documentRegisterPayloadSchema,
  jobPhotoUploadTicketRequestSchema,
} from '@werkflow/contracts/uploads';
import { workArtifactDraftSchema } from '@werkflow/contracts/work-artifact-draft';
import type { FieldWorkPack } from '@werkflow/contracts/work-pack';

// The photos and Arbeitsnachweise of one session of the stand-in server. The rules are the server's in
// short: a photo has a ticket, its bytes and one registration, and a report names only registered photos.

type Upload = { contentType: string; start: string | null; registered: boolean };
const ACCEPTED: FieldSyncVerdict = { outcome: 'accepted', code: 'accepted' };
const REPLAYED: FieldSyncVerdict = { outcome: 'replayed', code: 'replayed' };
const INVALID: FieldSyncVerdict = { outcome: 'rejected', code: 'invalid' };

/** `storage` is where a photo's bytes go, without its id. */
export function createStandInReports(storage: string) {
  const uploads = new Map<string, Upload>();
  const reports = new Map<
    string,
    { jobId: string; artifactId: string; kind: string; title: string; photos: number }
  >();

  function write(operation: unknown): FieldSyncVerdict & { operationId: string } {
    const { operationId, kind, payload } = fieldSyncEnvelopeSchema.parse(operation);
    if (kind === DOCUMENT_REGISTER_KIND) {
      const upload = uploads.get(documentRegisterPayloadSchema.parse(payload).documentId);
      if (!upload?.start) return { operationId, outcome: 'retry', code: 'upload_missing' };
      if (upload.registered) return { operationId, ...REPLAYED };
      upload.registered = true;
      return { operationId, ...ACCEPTED };
    }
    if (kind !== WORK_ARTIFACT_DRAFT_KIND) throw new Error(`The stand-in writes no ${kind}.`);
    if (reports.has(operationId)) return { operationId, ...REPLAYED };
    const { jobId, artifactId, kind: artifact, title, photos } = workArtifactDraftSchema.parse(payload);
    if (!photos.every(({ documentId }) => uploads.get(documentId)?.registered))
      return { operationId, ...INVALID };
    reports.set(operationId, { jobId, artifactId, kind: artifact, title, photos: photos.length });
    return { operationId, ...ACCEPTED };
  }

  return {
    ticket(body: unknown) {
      const { documentId, contentType } = jobPhotoUploadTicketRequestSchema.parse(body);
      uploads.set(documentId, { contentType, start: null, registered: false });
      return {
        documentId,
        contentType,
        uploadUrl: `${storage}/${documentId}`,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      };
    },
    /** Takes the bytes of a photo. Answers whether it has a ticket. */
    store(documentId: string, bytes: Uint8Array): boolean {
      const upload = uploads.get(documentId);
      if (upload) upload.start = Buffer.from(bytes.subarray(0, 3)).toString('hex');
      return upload !== undefined;
    },
    stateOf(documentId: string) {
      const upload = uploads.get(documentId);
      const state = !upload
        ? 'none'
        : upload.registered
          ? 'registered'
          : upload.start
            ? 'uploaded'
            : 'reserved';
      return { documentId, state };
    },
    takes: (body: unknown): boolean =>
      fieldSyncBatchSchema.parse(body).operations.every((operation) => {
        const { kind } = fieldSyncEnvelopeSchema.parse(operation);
        return kind === DOCUMENT_REGISTER_KIND || kind === WORK_ARTIFACT_DRAFT_KIND;
      }),
    take: (body: unknown) => ({ results: fieldSyncBatchSchema.parse(body).operations.map(write) }),
    /** The reports of a job as its work pack lists them. */
    evidenceOf: (jobId: string): FieldWorkPack['evidence']['items'] =>
      [...reports.values()]
        .filter((report) => report.jobId === jobId)
        .map(({ artifactId, kind, title }) => ({
          id: artifactId,
          revisionId: artifactId,
          kind,
          status: 'draft',
          title,
        })),
    /** What arrived, for a flow. `jpeg` says whether each photo is one, by its name and by its bytes. */
    arrived: () => ({
      reports: [...reports.values()].map(({ title, photos }) => ({ title, photos })),
      photos: [...uploads.values()].filter(({ registered }) => registered).length,
      jpeg: [...uploads.values()].every(
        ({ contentType, start }) => contentType === 'image/jpeg' && start === 'ffd8ff',
      ),
    }),
  };
}
