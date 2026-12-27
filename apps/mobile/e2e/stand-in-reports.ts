import { isDeepStrictEqual } from 'node:util';
import {
  DOCUMENT_REGISTER_KIND,
  fieldSyncBatchSchema,
  fieldSyncEnvelopeSchema,
  WORK_ARTIFACT_DRAFT_KIND,
} from '@werkflow/contracts/operations';
import { FORBIDDEN, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import {
  documentRegisterPayloadSchema,
  jobPhotoUploadTicketRequestSchema,
} from '@werkflow/contracts/uploads';
import {
  workArtifactDraftSchema,
  type WorkArtifactDraftInput,
} from '@werkflow/contracts/work-artifact-draft';
import type { FieldWorkPack } from '@werkflow/contracts/work-pack';

// The photos and Arbeitsnachweise of one person in one organization. The rules are the server's in
// short: a photo has a ticket, its bytes and one registration, and a report names only registered photos.

type Upload = { jobId: string; contentType: string; start: string | null; registeredName: string | null };
const CONFLICT: FieldSyncVerdict = { outcome: 'rejected', code: 'idempotency_conflict' };
const UNAUTHENTICATED: FieldSyncVerdict = { outcome: 'retry', code: 'unauthenticated' };
const ACCEPTED: FieldSyncVerdict = { outcome: 'accepted', code: 'accepted' };
const REPLAYED: FieldSyncVerdict = { outcome: 'replayed', code: 'replayed' };
const INVALID: FieldSyncVerdict = { outcome: 'rejected', code: 'invalid' };

/** `storage` is where a photo's bytes go, without its id. */
export function createStandInReports(
  storage: string,
  owner: { userId: string; organizationId: string },
  allowed: (jobId: string) => boolean,
) {
  const uploads = new Map<string, Upload>();
  const reports = new Map<string, { capturedAt: string; draft: WorkArtifactDraftInput }>();

  function write(operation: unknown): FieldSyncVerdict & { operationId: string } {
    const { operationId, kind, payload, actorUserId, organizationId, capturedAt } =
      fieldSyncEnvelopeSchema.parse(operation);
    const denied = { operationId, ...FORBIDDEN };
    if (organizationId !== owner.organizationId)
      return { operationId, outcome: 'rejected', code: 'organization_mismatch' };
    const wrongPerson = { operationId, ...UNAUTHENTICATED };
    if (actorUserId && actorUserId.toLowerCase() !== owner.userId.toLowerCase()) return wrongPerson;
    if (kind === DOCUMENT_REGISTER_KIND) {
      const { documentId, jobId, uploaderId, fileName } = documentRegisterPayloadSchema.parse(payload);
      const upload = uploads.get(documentId);
      if (uploaderId !== owner.userId) return wrongPerson;
      if (upload?.registeredName)
        return {
          operationId,
          ...(upload.jobId === jobId && upload.registeredName === fileName ? REPLAYED : CONFLICT),
        };
      if (!allowed(jobId) || (upload && upload.jobId !== jobId)) return denied;
      if (!upload?.start) return { operationId, outcome: 'retry', code: 'upload_missing' };
      upload.registeredName = fileName;
      return { operationId, ...ACCEPTED };
    }
    if (kind !== WORK_ARTIFACT_DRAFT_KIND) throw new Error(`The stand-in writes no ${kind}.`);
    const draft = workArtifactDraftSchema.parse(payload);
    const { authorId, jobId, photos } = draft;
    if (authorId !== owner.userId) return wrongPerson;
    const previous = reports.get(operationId);
    if (previous)
      return { operationId, ...(isDeepStrictEqual(previous, { capturedAt, draft }) ? REPLAYED : CONFLICT) };
    if (!allowed(jobId)) return denied;
    if (
      !photos.every(
        ({ documentId }) =>
          uploads.get(documentId)?.registeredName && uploads.get(documentId)?.jobId === jobId,
      )
    )
      return { operationId, ...INVALID };
    reports.set(operationId, { capturedAt, draft });
    return { operationId, ...ACCEPTED };
  }

  return {
    ticket(body: unknown) {
      const { documentId, contentType, jobId } = jobPhotoUploadTicketRequestSchema.parse(body);
      const existing = uploads.get(documentId);
      if (existing?.registeredName) return CONFLICT;
      if (!allowed(jobId)) return null;
      if (!existing) uploads.set(documentId, { jobId, contentType, start: null, registeredName: null });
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
      if (upload && !allowed(upload.jobId)) return false;
      if (upload?.registeredName) return false;
      if (upload) upload.start = Buffer.from(bytes.subarray(0, 3)).toString('hex');
      return upload !== undefined;
    },
    stateOf(documentId: string) {
      const upload = uploads.get(documentId);
      const state = !upload
        ? 'none'
        : upload.registeredName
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
        .filter(({ draft }) => draft.jobId === jobId)
        .map(({ draft: { artifactId, revisionId, kind, title } }) => ({
          id: artifactId,
          revisionId,
          kind,
          status: 'draft',
          title,
        })),
    /** What arrived, for a flow. `jpeg` says whether each photo is one, by its name and by its bytes. */
    arrived: () => ({
      reports: [...reports.values()].map(({ draft: { title, photos } }) => ({
        title,
        photos: photos.length,
      })),
      photos: [...uploads.values()].filter(({ registeredName }) => registeredName).length,
      jpeg: [...uploads.values()].every(
        ({ contentType, start }) => contentType === 'image/jpeg' && start === 'ffd8ff',
      ),
    }),
  };
}
