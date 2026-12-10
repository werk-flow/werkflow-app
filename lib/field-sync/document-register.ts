import 'server-only';

import { registerJobPhoto, type JobPhotoRegisterError } from '@/lib/documents/job-photo-upload';
import type { ActionContext } from '@/lib/org/action-context';
import { FORBIDDEN, INVALID, UNAVAILABLE, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { documentRegisterPayloadSchema } from '@werkflow/contracts/uploads';

// The `document.register` operation of field sync v1: a job photo the person
// uploaded through a v1 upload ticket becomes a document of the job, once per
// document id (decision record 0010, the photo upload amendment). No bytes and
// no storage key pass here; the server derives the key from the id and the caller.

/** Every way a registration writes nothing, with its outcome. TypeScript fails on an unmapped code. */
const REFUSAL_VERDICTS: Record<JobPhotoRegisterError, FieldSyncVerdict> = {
  // Another person's session on the same phone never registers the photo as theirs: it waits.
  uploader_changed: { outcome: 'retry', code: 'unauthenticated' },
  // The assignment went, or the document id is another person's.
  not_authorized: FORBIDDEN,
  // The job is not in the caller's organization: deleted, or never there.
  job_not_found: { outcome: 'rejected', code: 'not_found' },
  // Storage holds no bytes for the key: the device uploads them, then sends again.
  upload_missing: { outcome: 'retry', code: 'upload_missing' },
  invalid_file: INVALID,
  idempotency_conflict: { outcome: 'rejected', code: 'idempotency_conflict' },
  load_failed: UNAVAILABLE,
  register_failed: UNAVAILABLE,
};

/** Registers one `document.register` operation for a caller whose membership in the organization is established. */
export async function replayDocumentRegister(
  context: ActionContext,
  operation: { payload: unknown },
): Promise<FieldSyncVerdict> {
  const payload = documentRegisterPayloadSchema.safeParse(operation.payload);
  if (!payload.success) return INVALID;
  const result = await registerJobPhoto(context, payload.data);
  if (!result.success) return REFUSAL_VERDICTS[result.error];
  return result.replayed
    ? { outcome: 'replayed', code: 'replayed' }
    : { outcome: 'accepted', code: 'accepted' };
}
