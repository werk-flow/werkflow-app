import 'server-only';

import { createHash } from 'node:crypto';
import type { ActionFailure } from '@/lib/action-result';
import { canonicalize } from '@/lib/format/canonical-json';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isJsonRecord } from '@/lib/supabase/json';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { touchesClosedTimePeriod } from '@/lib/time-tracking/closed-periods';
import { Constants, type Json } from '@werkflow/database-types';
import { loadSubjectIdentity } from './source-context';
import {
  loadSubmissionContexts,
  namedSources,
  proposeSubmission,
  submissionResponsibility,
  submissionShapeError,
  submissionSourceInputs,
} from './submission';
import {
  checkCorrectionTimeline,
  correctionOperationExists,
  readCorrectionTimelineRevision,
} from './timeline-server';
import { correctionDayOwner } from './timeline-validation';
import type { TimeCorrectionSnapshot, TimeCorrectionSource, TimeCorrectionStatus } from './types';
import type { SubmitTimeCorrectionInput } from './validation';

// Files one `Zeitkorrektur` for a caller the entry point established: the
// web's Server Action `submitTimeCorrection` (actions.ts) and the phone's
// `time.correction_request` operation (lib/field-sync/time-correction-request.ts)
// call it with the same parsed input. It reads no cookie. The database
// function create_time_correction_request records the request; this module
// decides everything it can before that call and maps its answer.

/** The codes a database function of time corrections raises, as the actions answer them. */
const RPC_FAILURES = [
  'time_correction_not_responsible',
  'time_correction_self_approval_forbidden',
  'time_correction_stale_source',
  'time_correction_timeline_changed',
  'time_correction_stale_revision',
  'time_correction_comment_required',
  'time_correction_not_submitted',
  'time_correction_not_withdrawable',
  'time_correction_multiple_application_sources',
  'time_correction_idempotency_conflict',
  'time_correction_already_open',
  'period_closed',
] as const;

type TimeCorrectionRpcFailure = (typeof RPC_FAILURES)[number] | 'request_not_found' | 'request_failed';

/** The refusals the submission's own checks answer before the database call. */
const SUBMISSION_REFUSALS = [
  'invalid_shape',
  'activity_context_required',
  'source_required',
  'not_authorized',
  'subject_not_found',
  'not_responsible',
  'self_approval_not_allowed',
  'responsibility_load_failed',
  'load_failed',
  'source_not_found',
  'calendar_incomplete_source',
  'invalid_time_order',
  'correction_open_time_too_long',
  'correction_crosses_midnight',
  'correction_ends_running_time',
  'recorded_time_too_old',
  'future_timestamp',
  'correction_timeline_conflict',
  'correction_timeline_unavailable',
  'time_correction_multiple_intervals',
  'time_correction_split_keeps_session_bounds',
  'time_correction_stale_source',
  'time_correction_timeline_changed',
  'time_correction_multiple_application_sources',
  'period_closed',
] as const;

/** Every refusal of a submission. The phone's operation maps each to an outcome. */
export type TimeCorrectionSubmitRefusal = (typeof SUBMISSION_REFUSALS)[number] | TimeCorrectionRpcFailure;

export type TimeCorrectionSubmitResult =
  | {
      success: true;
      requestId: string;
      status: TimeCorrectionStatus;
      applicationId?: string | null | undefined;
      replayed: boolean;
    }
  | ActionFailure<TimeCorrectionSubmitRefusal>;

function digest(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(value)))
    .digest('hex');
}

/**
 * The request a resend under the same operation id must repeat, as the
 * database's attempt claim compares it: the submitted content as parsed,
 * without the organization, the actor and the operation id the claim keys on.
 * Nothing derived from recorded time enters it, so a source the office
 * changes later never turns a true resend into another request.
 */
function submittedRequest(input: SubmitTimeCorrectionInput): Json {
  return {
    subjectEmployeeRecordId: input.subjectEmployeeRecordId,
    kind: input.kind,
    reason: input.reason,
    source: input.source ?? null,
    proposedFacts: input.proposedFacts,
    calendarAdjustment: input.calendarAdjustment ?? null,
  };
}

/** The answer of a correction function, or `request_failed` when it is not one. */
export function toCorrectionResult(data: Json | null): TimeCorrectionSubmitResult {
  if (!isJsonRecord(data)) return { success: false, error: 'request_failed' };
  const { requestId, applicationId, status: statusValue, replayed } = data;
  const status = Constants.public.Enums.time_correction_status.find((value) => value === statusValue);
  if (typeof requestId !== 'string' || status === undefined) {
    return { success: false, error: 'request_failed' };
  }
  return {
    success: true,
    requestId,
    ...(typeof applicationId === 'string' || applicationId === null ? { applicationId } : {}),
    status,
    replayed: replayed === true,
  };
}

/** The stable code of a correction function's error message. */
export function timeCorrectionFailureCode(message: string): TimeCorrectionRpcFailure {
  if (/deadlock detected|could not serialize access/.test(message)) return 'time_correction_timeline_changed';
  // A source that changed or was applied between the checks here and the function's lock.
  if (/time_correction_source_stale_or_wrong_subject|time_correction_source_already_applied/.test(message))
    return 'time_correction_stale_source';
  // One answer for both: another person's request must look like one that does not exist.
  if (/time_correction_not_(?:found|requester)/.test(message)) return 'request_not_found';
  // Another open request already covers this source.
  if (/time_correction_requests_open_scope_unique/.test(message)) return 'time_correction_already_open';
  // Another correction call, here or in another organization, recorded this operation id while
  // the request or its immediate application was being written.
  if (/time_correction_(?:events|applications)_operation_id_key/.test(message))
    return 'time_correction_idempotency_conflict';
  // The attempt claim of app_private.claim_write_attempt: another request or actor under this operation id.
  if (/\battempt_changed\b/.test(message)) return 'time_correction_idempotency_conflict';
  return RPC_FAILURES.find((code) => message.includes(code)) ?? 'request_failed';
}

/** A helper's refusal as a submission refusal. A code outside the list is logged, never passed on unmapped. */
function submissionRefusal(code: string): ActionFailure<TimeCorrectionSubmitRefusal> {
  const known = SUBMISSION_REFUSALS.find((candidate) => candidate === code);
  if (known) return { success: false, error: known };
  logError('fileTimeCorrectionRequest: unlisted refusal', code);
  return { success: false, error: 'request_failed' };
}

/** Whether a proposal reaches into a closed period; null when the read failed. */
async function reachesClosedPeriod(organizationId: string, timestamps: string[]): Promise<boolean | null> {
  try {
    return await touchesClosedTimePeriod(createSupabaseAdminClient(), organizationId, timestamps);
  } catch (error) {
    logError('fileTimeCorrectionRequest: closed period read failed', error);
    return null;
  }
}

/**
 * The checks of a first send: no fact in a closed period, since its approval
 * could never apply, and a recorded timeline the proposal still fits. A
 * clock-out or break end at Berlin midnight closes the day before, as on
 * application. The timeline revision it fenced goes with the request.
 */
async function checkFirstSend(
  organizationId: string,
  proposal: {
    before: TimeCorrectionSnapshot;
    proposed: TimeCorrectionSnapshot;
    sources: TimeCorrectionSource[];
  },
  timelineRevision: number,
): Promise<{ success: true; revision: number } | ActionFailure<TimeCorrectionSubmitRefusal>> {
  const closed = await reachesClosedPeriod(
    organizationId,
    [...proposal.before.facts, ...proposal.proposed.facts].map((fact) =>
      correctionDayOwner(fact).toISOString(),
    ),
  );
  if (closed === null) return { success: false, error: 'load_failed' };
  if (closed) return { success: false, error: 'period_closed' };
  const timeline = await checkCorrectionTimeline(organizationId, [proposal], timelineRevision);
  return timeline.success ? timeline : submissionRefusal(timeline.error);
}

/** What create_time_correction_request records: the proposal, its sources and its fence. */
type RequestRecord = {
  subjectEmployeeRecordId: string;
  before: TimeCorrectionSnapshot;
  proposed: TimeCorrectionSnapshot;
  sources: TimeCorrectionSource[];
  /** What the submission named; the sources of a shift's new end are more. One open request covers it. */
  named: TimeCorrectionSource[];
  responsibilitySnapshot: { [key: string]: Json | undefined };
};

/** No proposal: a resend's record, which the database answers from the filed operation and never writes. */
const RESEND_SNAPSHOT: TimeCorrectionSnapshot = { schemaVersion: 1, facts: [] };

/** Calls the database function with the request's operation id and its submitted content. */
async function createRequest(
  context: ActionContext,
  input: SubmitTimeCorrectionInput,
  record: RequestRecord,
): Promise<TimeCorrectionSubmitResult> {
  const { before, proposed, sources, named } = record;
  const { data, error } = await createSupabaseAdminClient().rpc(
    'create_time_correction_request',
    rpcArgs('create_time_correction_request', {
      p_organization_id: context.orgId,
      p_subject_employee_record_id: record.subjectEmployeeRecordId,
      p_actor_id: context.userId,
      p_operation_id: input.operationId,
      p_kind: input.kind,
      p_reason: input.reason,
      p_source_scope_key: digest({
        organizationId: context.orgId,
        subjectEmployeeRecordId: record.subjectEmployeeRecordId,
        sources: named,
        proposedFacts: sources.length === 0 ? proposed.facts : undefined,
      }),
      p_source_fingerprint: digest({ sources, beforeSnapshot: before }),
      p_before_snapshot: before,
      p_proposed_snapshot: proposed,
      p_sources: sources,
      p_responsibility_snapshot: record.responsibilitySnapshot,
      p_request: submittedRequest(input),
    }),
  );
  if (error) return { success: false, error: timeCorrectionFailureCode(error.message) };
  return toCorrectionResult(data);
}

/**
 * Whose time a submission may change: `own` only the caller's, as the phone
 * files it; `organization` whatever the caller's role and time-approval
 * responsibility allow, as the web files it.
 */
type SubmissionScope = 'own' | 'organization';

/**
 * Files one correction for an established caller in the input's
 * organization. Only Admin and Büro move time to another person, and never
 * in the `own` scope; a request for anyone but the caller rests on the
 * caller's time-approval responsibility. A resend of an operation the caller
 * filed goes from these checks straight to the database function's
 * idempotency check: the recorded time it was judged against may have
 * changed since, and the function answers from the filed operation.
 */
export async function fileTimeCorrectionRequest(
  context: ActionContext,
  input: SubmitTimeCorrectionInput,
  scope: SubmissionScope,
): Promise<TimeCorrectionSubmitResult> {
  // The caller was established in one organization; the input never names another.
  if (input.organizationId !== context.orgId) return { success: false, error: 'not_authorized' };
  const shapeError = submissionShapeError(input);
  if (shapeError) return submissionRefusal(shapeError);
  // Moving time to another person is an office decision (owner decision): an
  // employee never proposes it, so no answer reveals another person's time.
  if (input.kind === 'reassign' && (scope === 'own' || !context.isManagerOrAbove)) {
    return { success: false, error: 'not_authorized' };
  }
  const subject = await loadSubjectIdentity(context.orgId, input.subjectEmployeeRecordId);
  if (typeof subject === 'string') return { success: false, error: subject };
  if (scope === 'own' && subject.userId !== context.userId)
    return { success: false, error: 'not_authorized' };

  const responsibility = await submissionResponsibility(context.orgId, context.userId, subject);
  if (!responsibility.success) return submissionRefusal(responsibility.error);
  if (await correctionOperationExists(context.orgId, context.userId, input.operationId)) {
    return createRequest(context, input, {
      subjectEmployeeRecordId: subject.id,
      before: RESEND_SNAPSHOT,
      proposed: RESEND_SNAPSHOT,
      sources: [],
      named: [],
      responsibilitySnapshot: responsibility.snapshot,
    });
  }

  const initialTimeline = await readCorrectionTimelineRevision(context.orgId);
  if (!initialTimeline.success) return submissionRefusal(initialTimeline.error);
  const sourceInputs = submissionSourceInputs(input);
  if (
    input.calendarAdjustment &&
    sourceInputs.filter((source) => source?.kind === 'correction_application').length > 1
  ) {
    return { success: false, error: 'time_correction_multiple_application_sources' };
  }
  const loaded = await loadSubmissionContexts(context.orgId, subject, sourceInputs);
  if (!loaded.success) return loaded;
  const proposal = await proposeSubmission({
    submission: input,
    subject,
    sourceInputs,
    contexts: loaded.contexts,
  });
  if (!proposal.success) return submissionRefusal(proposal.error);
  const fence = await checkFirstSend(context.orgId, proposal, initialTimeline.revision);
  if (!fence.success) return fence;
  return createRequest(context, input, {
    subjectEmployeeRecordId: subject.id,
    before: proposal.before,
    proposed: proposal.proposed,
    sources: proposal.sources,
    named: namedSources(loaded.contexts),
    responsibilitySnapshot: { ...responsibility.snapshot, timelineRevision: fence.revision },
  });
}
