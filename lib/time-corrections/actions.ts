'use server';

import type { ActionFailure } from '@/lib/action-result';
import { revalidatePath } from 'next/cache';

import { getAuthenticatedUser } from '@/lib/data/cached';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { logReadFailure, loggedRead } from '@/lib/data/read-request-cache';
import { authorizeResponsibilityForTarget } from '@/lib/responsibilities/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { checkCorrectionReviewTimeline, correctionOperationExists } from './timeline-server';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import type { Json, Tables } from '@werkflow/database-types';
import { fileTimeCorrectionRequest, timeCorrectionFailureCode, toCorrectionResult } from './submission-write';

import { correctionSourceId, namesAnotherPerson, type TimeCorrectionResult } from './types';
import {
  reviewTimeCorrectionSchema,
  submitTimeCorrectionSchema,
  type ReviewTimeCorrectionInput,
  type SubmitTimeCorrectionInput,
} from './validation';
import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';

// The Server Actions that write time corrections: submit, review, withdraw
// and resubmit a request, and review several at once. Filing a request lives
// in submission-write.ts, which the phone's operation calls too. The reads
// live in read-actions.ts; the provisional projection the time-tracking entry
// reads merge in lives in provisional-projection-read.ts.

const withdrawCorrectionSchema = z.object({ requestId: uuidSchema, operationId: uuidSchema });
const resubmitCorrectionSchema = z.object({
  requestId: uuidSchema,
  expectedRevision: z.number().int().min(0),
  reason: z.string().max(4000),
  operationId: uuidSchema,
});
const reviewCorrectionsBatchSchema = z.object({
  requests: z.array(z.object({ requestId: uuidSchema, expectedRevision: z.number().int().min(0) })).max(100),
  decision: z.enum(['approve', 'reject']),
  comment: z.string().max(4000).nullable(),
});

/**
 * The caller in the organization of a request they named by its id. A request of
 * an organization they are no member of answers like one that does not exist, so
 * nobody learns which ids exist.
 */
async function resolveRequestReviewer(organizationId: string) {
  const caller = await resolveActionContextFor(organizationId);
  if (!caller.success && caller.error === 'not_a_member')
    return { success: false as const, error: 'request_not_found' as const };
  return caller;
}

function revalidateCorrectionSurfaces(): void {
  revalidatePath('/zeiterfassung');
  revalidatePath('/aufgaben');
  revalidatePath('/auftraege');
}

export async function submitTimeCorrection(
  rawInput: SubmitTimeCorrectionInput,
): Promise<TimeCorrectionResult> {
  const parsed = submitTimeCorrectionSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const caller = await resolveActionContextFor(parsed.data.organizationId);
  if (!caller.success) return caller;
  const result = await fileTimeCorrectionRequest(caller.context, parsed.data, 'organization');
  if (result.success) revalidateCorrectionSurfaces();
  return result;
}

export async function reviewTimeCorrection(
  rawInput: ReviewTimeCorrectionInput,
): Promise<TimeCorrectionResult> {
  const parsed = reviewTimeCorrectionSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  if ((input.decision === 'reject' || input.decision === 'clarify') && !input.comment) {
    return { success: false, error: 'comment_required' };
  }
  const user = await getAuthenticatedUser();
  if (!user) return { success: false, error: 'not_authenticated' };
  const admin = createSupabaseAdminClient();
  const { data: request, error: requestError } = await loggedRead(
    'reviewTimeCorrection: time_correction_requests read failed',
    admin
      // tenant-scope: by-id-then-verified — the caller's time-approval responsibility in the request's organization is authorized below before the decision
      .from('time_correction_requests')
      .select('organization_id, subject_user_id')
      .eq('id', input.requestId)
      .maybeSingle(),
  );
  if (requestError) return { success: false, error: 'load_failed' };
  if (!request) return { success: false, error: 'request_not_found' };
  const caller = await resolveRequestReviewer(request.organization_id);
  if (!caller.success) return caller;
  const { data: membership, error: membershipError } = await loggedRead(
    'reviewTimeCorrection: organization_members read failed',
    admin
      .from('organization_members')
      .select('role')
      .eq('organization_id', request.organization_id)
      .eq('user_id', request.subject_user_id)
      .maybeSingle(),
  );
  if (membershipError) return { success: false, error: 'load_failed' };
  if (!membership) return { success: false, error: 'subject_not_found' };
  const authorization = await authorizeResponsibilityForTarget({
    organizationId: request.organization_id,
    responsibility: 'time_approval',
    actorUserId: user.id,
    targetUserId: request.subject_user_id,
    targetRole: membership.role,
  });
  if (!authorization.success) {
    return { success: false, error: authorization.error };
  }
  let timelineRevision: number | undefined;
  if (
    input.decision === 'approve' &&
    !(await correctionOperationExists(request.organization_id, user.id, input.operationId))
  ) {
    const timelineError = await checkCorrectionReviewTimeline(request.organization_id, [input]);
    if (!timelineError.success) return timelineError;
    timelineRevision = timelineError.revision;
  }
  const responsibilitySnapshot: Json = {
    ...(timelineRevision !== undefined ? { timelineRevision } : {}),
    holderEmployeeRecordId: authorization.holder.employeeRecordId,
    source: authorization.holder.source,
    configurationId: authorization.effective.configurationId,
    resolvedAt: new Date().toISOString(),
  };
  // tenant-scope: by-id-then-verified — the caller's time-approval responsibility in the request's organization is authorized above
  const { data, error } = await admin.rpc(
    'decide_time_correction',
    rpcArgs('decide_time_correction', {
      p_request_id: input.requestId,
      p_actor_id: user.id,
      p_operation_id: input.operationId,
      p_expected_revision: input.expectedRevision,
      p_decision: input.decision,
      p_comment: input.comment,
      p_responsibility_snapshot: responsibilitySnapshot,
    }),
  );
  if (error) return { success: false, error: timeCorrectionFailureCode(error.message) };
  revalidateCorrectionSurfaces();
  return toCorrectionResult(data);
}

export async function withdrawTimeCorrection(rawInput: {
  requestId: string;
  operationId: string;
}): Promise<TimeCorrectionResult> {
  const parsedInput = withdrawCorrectionSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const input = parsedInput.data;
  const user = await getAuthenticatedUser();
  if (!user) return { success: false, error: 'not_authenticated' };
  // tenant-scope: own-user-row — the function refuses an actor who is not the request's author before it changes or answers anything, a repeated operation id included
  const { data, error } = await createSupabaseAdminClient().rpc('withdraw_time_correction', {
    p_request_id: input.requestId,
    p_actor_id: user.id,
    p_operation_id: input.operationId,
  });
  if (error) return { success: false, error: timeCorrectionFailureCode(error.message) };
  revalidateCorrectionSurfaces();
  return toCorrectionResult(data);
}

/** Every source link of one revision, in its order; one shift can have more than one page of them. */
function readRevisionSources(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  request: { organizationId: string; id: string; revision: number },
) {
  return readCompleteRows(
    (from, to) =>
      admin
        .from('time_correction_request_sources')
        .select('*')
        .eq('organization_id', request.organizationId)
        .eq('request_id', request.id)
        .eq('revision', request.revision)
        .order('ordinal')
        .range(from, to),
    LIST_ROW_CAP,
  );
}

export async function resubmitTimeCorrection(rawInput: {
  requestId: string;
  expectedRevision: number;
  reason: string;
  operationId: string;
}): Promise<TimeCorrectionResult> {
  const parsedInput = resubmitCorrectionSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const input = parsedInput.data;
  if (input.reason.trim().length < 3 || input.reason.trim().length > 2000) {
    return { success: false, error: 'invalid_input' };
  }
  const user = await getAuthenticatedUser();
  if (!user) return { success: false, error: 'not_authenticated' };
  const admin = createSupabaseAdminClient();
  const { data: request, error: requestError } = await loggedRead(
    'resubmitTimeCorrection: time_correction_requests read failed',
    admin
      // tenant-scope: by-id-then-verified — the request's author is compared with the signed-in person below, before anything else is answered
      .from('time_correction_requests')
      .select('organization_id, source_scope_key, current_revision, kind, subject_user_id, requested_by')
      .eq('id', input.requestId)
      .maybeSingle(),
  );
  if (requestError) return { success: false, error: 'load_failed' };
  // Another person's request answers like one that does not exist.
  if (!request || request.requested_by !== user.id) return { success: false, error: 'request_not_found' };
  if (request.current_revision !== input.expectedRevision) {
    return { success: false, error: 'time_correction_stale_revision' };
  }
  const caller = await resolveActionContextFor(request.organization_id);
  if (!caller.success) return caller;
  // Only Admin and Büro move time to another person, on resubmission too.
  if (request.kind === 'reassign' && !caller.context.isManagerOrAbove) {
    return { success: false, error: 'not_authorized' };
  }
  const [{ data: revision, error: revisionError }, { data: sources, error: sourcesError }] =
    await Promise.all([
      loggedRead(
        'resubmitTimeCorrection: time_correction_request_revisions read failed',
        admin
          .from('time_correction_request_revisions')
          .select('*')
          .eq('organization_id', request.organization_id)
          .eq('request_id', input.requestId)
          .eq('revision', input.expectedRevision)
          .maybeSingle(),
      ),
      loggedRead(
        'resubmitTimeCorrection: time_correction_request_sources read failed',
        readRevisionSources(admin, {
          organizationId: request.organization_id,
          id: input.requestId,
          revision: input.expectedRevision,
        }),
      ),
    ]);
  // A failed source read must never submit a revision without its source links.
  if (revisionError || sourcesError || !sources) return { success: false, error: 'load_failed' };
  if (!revision) return { success: false, error: 'request_not_found' };
  if (namesAnotherPerson(request, revision.proposed_snapshot))
    return { success: false, error: 'invalid_shape' };
  const sourcePayload = sources.flatMap((source) => {
    const sourceId = correctionSourceId(source);
    return sourceId ? [{ kind: source.source_kind, id: sourceId, version: source.source_version }] : [];
  });
  // tenant-scope: by-id-then-verified — the request's author and the caller's membership in its organization are checked above, and the function refuses any other actor before it changes or answers anything
  const { data, error } = await admin.rpc('revise_time_correction_request', {
    p_request_id: input.requestId,
    p_actor_id: user.id,
    p_operation_id: input.operationId,
    p_expected_revision: input.expectedRevision,
    p_reason: input.reason.trim(),
    p_source_scope_key: request.source_scope_key,
    p_source_fingerprint: revision.source_fingerprint,
    p_before_snapshot: revision.before_snapshot,
    p_proposed_snapshot: revision.proposed_snapshot,
    p_sources: sourcePayload,
  });
  if (error) return { success: false, error: timeCorrectionFailureCode(error.message) };
  revalidateCorrectionSurfaces();
  return toCorrectionResult(data);
}

/**
 * The caller's time-approval responsibility for the subject of every request
 * of a batch, in one organization; the first refusal stops the batch.
 */
async function authorizeBatchTargets(
  organizationId: string,
  actorUserId: string,
  roots: Pick<Tables<'time_correction_requests'>, 'subject_user_id'>[],
): Promise<{ success: true } | ActionFailure> {
  const userIds = [...new Set(roots.map((request) => request.subject_user_id))];
  const { data: memberships, error: membershipError } = await readInBatches(userIds, (batch) =>
    createSupabaseAdminClient()
      .from('organization_members')
      .select('user_id, role')
      .eq('organization_id', organizationId)
      .in('user_id', [...batch]),
  );
  if (membershipError) {
    logReadFailure('reviewTimeCorrectionsBatch: memberships failed', membershipError);
    return { success: false, error: 'fetch_failed' };
  }
  const roleByUser = new Map(memberships.map((membership) => [membership.user_id, membership.role]));
  for (const request of roots) {
    const targetRole = roleByUser.get(request.subject_user_id);
    if (!targetRole) return { success: false, error: 'subject_not_found' };
    const authorization = await authorizeResponsibilityForTarget({
      organizationId,
      responsibility: 'time_approval',
      actorUserId,
      targetUserId: request.subject_user_id,
      targetRole,
    });
    if (!authorization.success) return { success: false, error: authorization.error };
  }
  return { success: true };
}

export async function reviewTimeCorrectionsBatch(rawInput: {
  requests: Array<{ requestId: string; expectedRevision: number }>;
  decision: 'approve' | 'reject';
  comment: string | null;
}): Promise<{ success: true } | ActionFailure> {
  const parsedInput = reviewCorrectionsBatchSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const input = parsedInput.data;
  if (input.requests.length === 0 || input.requests.length > 100) {
    return { success: false, error: 'invalid_input' };
  }
  if (input.decision === 'reject' && !input.comment?.trim()) {
    return { success: false, error: 'comment_required' };
  }
  const user = await getAuthenticatedUser();
  if (!user) return { success: false, error: 'not_authenticated' };
  const admin = createSupabaseAdminClient();
  const requestIds = input.requests.map((request) => request.requestId);
  const { data: roots, error: rootError } = await readInBatches(requestIds, (batch) =>
    admin
      // tenant-scope: by-id-then-verified — the requests must share one organization, and the caller's time-approval responsibility in it is authorized below before any decision
      .from('time_correction_requests')
      .select('id, organization_id, subject_user_id')
      .in('id', [...batch]),
  );
  if (rootError) {
    logReadFailure('reviewTimeCorrectionsBatch: requests failed', rootError);
    return { success: false, error: 'fetch_failed' };
  }
  if (roots.length !== requestIds.length) return { success: false, error: 'request_not_found' };
  const [organizationId, ...otherOrganizationIds] = new Set(roots.map((request) => request.organization_id));
  // One organization per batch. A second one answers like an unknown id: nobody learns which ids exist.
  if (!organizationId || otherOrganizationIds.length > 0)
    return { success: false, error: 'request_not_found' };
  const caller = await resolveRequestReviewer(organizationId);
  if (!caller.success) return caller;
  const targets = await authorizeBatchTargets(organizationId, user.id, roots);
  if (!targets.success) return targets;
  let timelineRevision: number | undefined;
  if (input.decision === 'approve') {
    const timelineError = await checkCorrectionReviewTimeline(organizationId, input.requests);
    if (!timelineError.success) return timelineError;
    timelineRevision = timelineError.revision;
  }
  const operationIds = input.requests.map(() => crypto.randomUUID());
  // tenant-scope: by-id-then-verified — the requests share one organization, and the caller's time-approval responsibility in it is authorized above
  const { error } = await admin.rpc(
    'decide_time_correction_batch',
    rpcArgs('decide_time_correction_batch', {
      p_request_ids: requestIds,
      p_actor_id: user.id,
      p_operation_ids: operationIds,
      p_expected_revisions: input.requests.map((request) => request.expectedRevision),
      p_decision: input.decision,
      p_comment: input.comment,
      p_responsibility_snapshot: {
        mode: 'batch',
        ...(timelineRevision !== undefined ? { timelineRevision } : {}),
        resolvedAt: new Date().toISOString(),
      },
    }),
  );
  if (error) return { success: false, error: timeCorrectionFailureCode(error.message) };
  revalidateCorrectionSurfaces();
  return { success: true };
}
