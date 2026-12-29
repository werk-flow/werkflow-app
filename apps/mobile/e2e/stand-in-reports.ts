import { fieldArtifactSchema } from '@werkflow/contracts/field-artifact';
import {
  customerDecisionPayloadSchema,
  WORK_ARTIFACT_CUSTOMER_DECISION_KIND,
} from '@werkflow/contracts/customer-decision';
import { isDeepStrictEqual } from 'node:util';
import {
  DOCUMENT_REGISTER_KIND,
  fieldSyncBatchSchema,
  fieldSyncEnvelopeSchema,
  WORK_ARTIFACT_DRAFT_KIND,
} from '@werkflow/contracts/operations';
import { FORBIDDEN, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import {
  discardSignatureRequestSchema,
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
  signature: { artifactId: string; revisionId: string } | undefined;
  sizeBytes: number;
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
  changeRevision: () => boolean | 'void' = () => false,
) {
  const key = (id: string) => `${owner.organizationId}/${id}`;
  function claimedByAnother(id: string) {
    const claimant = claims.get(key(id));
    return claimant !== undefined && claimant !== owner.userId;
  }
  const uploads = new Map<string, Upload>();
  const reports = new Map<string, { capturedAt: string; draft: WorkArtifactDraftInput }>();

  const changed = new Map<string, { id: string; number: number }>();
  function change(artifactId: string) {
    changed.set(artifactId, { id: crypto.randomUUID(), number: (changed.get(artifactId)?.number ?? 1) + 1 });
  }
  const voided = new Set<string>();
  /** The job of each discarded signature. */
  const discarded = new Map<string, string>();
  const decisions = new Map<string, ReturnType<typeof customerDecisionPayloadSchema.parse>>();
  function checkRevision(artifactId: string, revisionId: string, jobId?: string): FieldSyncVerdict | null {
    const draft = [...reports.values()].find((item) => item.draft.artifactId === artifactId)?.draft;
    if (
      !draft ||
      !allowed(draft.jobId) ||
      (jobId && jobId !== draft.jobId) ||
      draft.visibility !== 'customer_facing'
    )
      return FORBIDDEN;
    if (voided.has(artifactId) || (changed.get(artifactId)?.id ?? draft.revisionId) !== revisionId)
      return { outcome: 'conflict', code: 'office_changed' };
    if ([...decisions.values()].some((decision) => decision.revisionId === revisionId))
      return { outcome: 'conflict', code: 'version_conflict' };
    return null;
  }

  function decide(operationId: string, payload: unknown): FieldSyncVerdict {
    const decision = customerDecisionPayloadSchema.parse(payload);
    const { recorderId, artifactId, revisionId, signature } = decision;
    if (recorderId !== owner.userId) return UNAUTHENTICATED;
    const previous = decisions.get(operationId);
    if (previous) return isDeepStrictEqual(previous, decision) ? REPLAYED : CONFLICT;
    const refusal = checkRevision(artifactId, revisionId);
    if (refusal) return refusal;
    if (signature) {
      if (signature.actionId === operationId) return INVALID;
      const upload = uploads.get(signature.documentId);
      if (!isDeepStrictEqual(upload?.signature, { artifactId, revisionId })) return FORBIDDEN;
      if (!upload?.registered) return { outcome: 'retry', code: 'upload_missing' };
    }
    decisions.set(operationId, decision);
    return ACCEPTED;
  }

  function write(operation: unknown): FieldSyncVerdict & { operationId: string } {
    const { operationId, kind, payload, actorUserId, organizationId, capturedAt } =
      fieldSyncEnvelopeSchema.parse(operation);
    const denied = { operationId, ...FORBIDDEN };
    if (organizationId !== owner.organizationId)
      return { operationId, outcome: 'rejected', code: 'organization_mismatch' };
    const wrongPerson = { operationId, ...UNAUTHENTICATED };
    if (actorUserId && actorUserId.toLowerCase() !== owner.userId.toLowerCase()) return wrongPerson;
    if (kind === WORK_ARTIFACT_CUSTOMER_DECISION_KIND)
      return { operationId, ...decide(operationId, payload) };
    if (kind === DOCUMENT_REGISTER_KIND) {
      const { documentId, jobId, uploaderId, fileName } = documentRegisterPayloadSchema.parse(payload);
      const upload = uploads.get(documentId);
      if (uploaderId !== owner.userId) return wrongPerson;
      if (claimedByAnother(documentId)) return denied;
      const missing = { operationId, outcome: 'retry', code: 'upload_missing' } as const;
      if (!upload) return missing;
      if (upload.signature && jobId !== upload.jobId) return denied;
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
          !uploads.get(documentId)?.signature &&
          uploads.get(documentId)?.registered &&
          uploads.get(documentId)?.request?.jobId === jobId,
      )
    )
      return { operationId, ...INVALID };
    reports.set(operationId, { capturedAt, draft });
    const edit = changeRevision();
    if (edit && draft.visibility === 'customer_facing') {
      if (edit === 'void') voided.add(draft.artifactId);
      else change(draft.artifactId);
    }
    return { operationId, ...ACCEPTED };
  }

  return {
    change,
    current(jobId: string, artifactId: string) {
      const draft = [...reports.values()].find((item) => item.draft.artifactId === artifactId)?.draft;
      if (
        !draft ||
        draft.kind !== 'work_report' ||
        draft.jobId !== jobId ||
        !allowed(jobId) ||
        draft.visibility !== 'customer_facing'
      )
        return FORBIDDEN;
      if (voided.has(artifactId)) return { outcome: 'conflict', code: 'office_changed' } as const;
      const revisionId = changed.get(artifactId)?.id ?? draft.revisionId;
      const { content } = draft;
      return fieldArtifactSchema.parse({
        artifactId,
        revisionId,
        revisionNumber: changed.get(artifactId)?.number ?? 1,
        title: draft.title,
        capturedAt: draft.capturedAt,
        summary: content.summary ?? null,
        customerStatement: content.customerStatement ?? null,
        requiresSignature: content.requiresSignature ?? false,
        requiresCustomerResponse: content.requiresCustomerResponse ?? false,
        decision: [...decisions.values()].find((item) => item.revisionId === revisionId)?.decision ?? null,
        attachments: draft.photos.map(({ documentId }) => ({
          documentId,
          name: uploads.get(documentId)?.request?.fileName,
          kind: 'supporting_evidence',
        })),
        content: {
          kind: draft.kind,
          visitStartedAt: content.visitStartedAt ?? null,
          visitEndedAt: content.visitEndedAt ?? null,
          performedWork: changed.has(artifactId)
            ? 'Ventil und Dichtung ersetzt'
            : (content.performedWork ?? null),
          outstandingWork: content.outstandingWork ?? null,
          materialsSummary: content.materialsSummary ?? null,
          nextVisitAt: content.nextVisitAt ?? null,
        },
      });
    },
    discardSignature(body: unknown): FieldSyncVerdict {
      const parsed = discardSignatureRequestSchema.safeParse(body);
      if (!parsed.success) return INVALID;
      const { documentId } = parsed.data;
      const discardedFor = discarded.get(documentId);
      if (discardedFor) return allowed(discardedFor) ? REPLAYED : FORBIDDEN;
      const upload = uploads.get(documentId);
      if (!upload?.registered || !upload.signature || !allowed(upload.jobId)) return FORBIDDEN;
      for (const { signature } of decisions.values())
        if (signature?.documentId === documentId) return { outcome: 'conflict', code: 'version_conflict' };
      uploads.delete(documentId);
      discarded.set(documentId, upload.jobId);
      return ACCEPTED;
    },
    ticket(body: unknown) {
      const { documentId, contentType, jobId, signature, sizeBytes } =
        jobPhotoUploadTicketRequestSchema.parse(body);
      if (claimedByAnother(documentId) || discarded.has(documentId)) return null;
      const existing = uploads.get(documentId);
      if (existing?.registered) return CONFLICT;
      if (!allowed(jobId)) return null;
      if (existing && !isDeepStrictEqual(existing.signature, signature)) return CONFLICT;
      if (signature) {
        const refusal = checkRevision(signature.artifactId, signature.revisionId, jobId);
        if (refusal) return refusal.code === 'forbidden' ? null : refusal;
        if (contentType !== 'image/png') return INVALID;
      }
      if (!existing) {
        claims.set(key(documentId), owner.userId);
        uploads.set(documentId, { jobId, contentType, start: null, registered: false, signature, sizeBytes });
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
      if (
        upload?.signature &&
        (bytes.byteLength !== upload.sizeBytes ||
          Buffer.from(bytes.subarray(0, 8)).toString('hex') !== '89504e470d0a1a0a')
      )
        return false;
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
        return (
          kind === WORK_ARTIFACT_CUSTOMER_DECISION_KIND ||
          kind === DOCUMENT_REGISTER_KIND ||
          kind === WORK_ARTIFACT_DRAFT_KIND
        );
      }),
    take: (body: unknown) => ({ results: fieldSyncBatchSchema.parse(body).operations.map(write) }),
    /** The reports of a job as its work pack lists them. */
    evidenceOf: (jobId: string): FieldWorkPack['evidence']['items'] =>
      [...reports.values()]
        .filter(({ draft }) => draft.jobId === jobId)
        .map(({ draft: { artifactId, revisionId, kind, title } }) => ({
          id: artifactId,
          revisionId: changed.get(artifactId)?.id ?? revisionId,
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
      decisions: decisions.size,
      signatures: [...uploads.values()].filter((upload) => upload.signature && upload.registered).length,
      changed: changed.size,
      signedChanges: [...decisions.values()].filter(
        (item) => item.signature && changed.get(item.artifactId)?.id === item.revisionId,
      ).length,
      photos: [...uploads.values()].filter(({ registered, signature }) => registered && !signature).length,
      jpeg: [...uploads.values()]
        .filter((upload) => !upload.signature)
        .every(({ contentType, start }) => contentType === 'image/jpeg' && start === 'ffd8ff'),
    }),
  };
}
