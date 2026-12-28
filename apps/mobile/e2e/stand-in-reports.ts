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

type Upload = {
  jobId: string;
  contentType: string;
  start: string | null;
  request?: { jobId: string; fileName: string };
  registered: boolean;
};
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
  claims: Map<string, string>,
) {
  const key = (id: string) => `${owner.organizationId}/${id}`;
  function claimedByAnother(id: string) {
    const claimant = claims.get(key(id));
    return claimant !== undefined && claimant !== owner.userId;
  }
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
      if (claimedByAnother(documentId)) return denied;
      const missing = { operationId, outcome: 'retry', code: 'upload_missing' } as const;
      if (!upload) return missing;
      // The first registration claims its inputs even before the bytes arrive.
      upload.request ??= { jobId, fileName };
      if (upload.request.jobId !== jobId || upload.request.fileName !== fileName)
        return { operationId, ...CONFLICT };
      if (upload.registered) return { operationId, ...REPLAYED };
      if (!allowed(jobId)) {
        upload.start = null;
        return denied;
      }
      if (!upload.start) return missing;
      upload.registered = true;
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
          uploads.get(documentId)?.registered && uploads.get(documentId)?.request?.jobId === jobId,
      )
    )
      return { operationId, ...INVALID };
    reports.set(operationId, { capturedAt, draft });
    return { operationId, ...ACCEPTED };
  }

  return {
    ticket(body: unknown) {
      const { documentId, contentType, jobId } = jobPhotoUploadTicketRequestSchema.parse(body);
      if (claimedByAnother(documentId)) return null;
      const existing = uploads.get(documentId);
      if (existing?.registered) return CONFLICT;
      if (!allowed(jobId)) return null;
      if (!existing) {
        claims.set(key(documentId), owner.userId);
        uploads.set(documentId, { jobId, contentType, start: null, registered: false });
      }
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
      if (upload?.registered) return false;
      if (upload) upload.start = Buffer.from(bytes.subarray(0, 3)).toString('hex');
      return upload !== undefined;
    },
    stateOf(id: string) {
      const documentId = id.toLowerCase();
      if (claimedByAnother(documentId)) return null;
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
      photos: [...uploads.values()].filter(({ registered }) => registered).length,
      jpeg: [...uploads.values()].every(
        ({ contentType, start }) => contentType === 'image/jpeg' && start === 'ffd8ff',
      ),
    }),
  };
}
