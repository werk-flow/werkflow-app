import 'server-only';

import { z } from '@/lib/zod';
import type { ActionContext } from '@/lib/org/action-context';
import {
  fileTimeCorrectionRequest,
  type TimeCorrectionSubmitRefusal,
} from '@/lib/time-corrections/submission-write';
import { submitTimeCorrectionSchema } from '@/lib/time-corrections/validation';
import { FORBIDDEN, INVALID, UNAVAILABLE, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';

// The `time.correction_request` operation of field sync v1: a `Zeitkorrektur`
// of the person's own recorded time, filed from the phone for the office to
// decide, through the same core as the web's `submitTimeCorrection`. The
// payload is that action's input without the organization and the operation
// id, which come from the established caller and the envelope. A late time
// event's `correction_required` answer leads here (decision record 0010).

const payloadSchema = z.strictObject(
  submitTimeCorrectionSchema.omit({ organizationId: true, operationId: true }).shape,
);

const STATE_MOVED: FieldSyncVerdict = { outcome: 'conflict', code: 'version_conflict' };
const OFFICE_CHANGED: FieldSyncVerdict = { outcome: 'conflict', code: 'office_changed' };

/** Every refusal of a submission, with its outcome. TypeScript fails on an unmapped code. */
const REFUSAL_VERDICTS: Record<TimeCorrectionSubmitRefusal, FieldSyncVerdict> = {
  invalid_shape: INVALID,
  activity_context_required: INVALID,
  source_required: INVALID,
  calendar_incomplete_source: INVALID,
  invalid_time_order: INVALID,
  correction_open_time_too_long: INVALID,
  correction_crosses_midnight: INVALID,
  correction_ends_running_time: INVALID,
  recorded_time_too_old: INVALID,
  future_timestamp: INVALID,
  time_correction_multiple_intervals: INVALID,
  time_correction_split_keeps_session_bounds: INVALID,
  time_correction_multiple_application_sources: INVALID,
  time_correction_comment_required: INVALID,
  // Another person's time, a reassignment, and a source or record the caller
  // cannot name in this organization: no answer tells which.
  not_authorized: FORBIDDEN,
  subject_not_found: FORBIDDEN,
  source_not_found: FORBIDDEN,
  not_responsible: FORBIDDEN,
  self_approval_not_allowed: FORBIDDEN,
  time_correction_not_responsible: FORBIDDEN,
  time_correction_self_approval_forbidden: FORBIDDEN,
  time_correction_not_requester: FORBIDDEN,
  period_closed: { outcome: 'rejected', code: 'closed_period' },
  time_correction_idempotency_conflict: { outcome: 'rejected', code: 'idempotency_conflict' },
  // The recorded time moved after the phone captured the proposal.
  time_correction_stale_source: STATE_MOVED,
  time_correction_timeline_changed: STATE_MOVED,
  time_correction_stale_revision: STATE_MOVED,
  correction_timeline_conflict: STATE_MOVED,
  time_correction_already_open: STATE_MOVED,
  time_correction_not_submitted: OFFICE_CHANGED,
  time_correction_not_withdrawable: OFFICE_CHANGED,
  responsibility_load_failed: UNAVAILABLE,
  load_failed: UNAVAILABLE,
  correction_timeline_unavailable: UNAVAILABLE,
  request_failed: UNAVAILABLE,
};

/**
 * Files one `time.correction_request` operation for a caller whose membership
 * in the organization is established. The envelope's operation id is the
 * request's operation id, so a resend files nothing twice.
 */
export async function replayTimeCorrectionRequest(
  context: ActionContext,
  operation: { operationId: string; payload: unknown },
): Promise<FieldSyncVerdict> {
  const parsed = payloadSchema.safeParse(operation.payload);
  if (!parsed.success) return INVALID;
  const result = await fileTimeCorrectionRequest(
    context,
    { ...parsed.data, organizationId: context.orgId, operationId: operation.operationId },
    'own',
  );
  if (!result.success) return REFUSAL_VERDICTS[result.error];
  return result.replayed
    ? { outcome: 'replayed', code: 'replayed' }
    : { outcome: 'accepted', code: 'accepted' };
}
