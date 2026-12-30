'use server';

import { revalidateWorkEvidenceViews } from '@/lib/work-artifacts/revalidate';
import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';

import { loggedRead, logReadErrors } from '@/lib/data/read-request-cache';
import { authenticateAndAuthorize, type AuthContext } from '@/lib/jobs/auth';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isJsonRecord, toJson } from '@/lib/supabase/json';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { captureUsage } from '@/lib/usage-statistics/capture';
import type { Database, Json } from '@werkflow/database-types';
import { discardStorageObjects, putStorageObject } from '@/lib/storage/r2';
import { logError } from '@/lib/logging';
import {
  fulfillInstructionEvidenceSchema,
  linkWorkArtifactDocumentSchema,
  linkWorkArtifactSourceSchema,
  removeInstructionEvidenceFulfillmentSchema,
  saveWorkArtifactSchema,
  voidWorkArtifactSchema,
  workArtifactActionSchema,
  workArtifactTargetSchema,
} from './validation';
import { discardSignatureUpload } from './signature-discard';
import { buildWorkArtifactExport } from './export';
import { mapArtifactError } from './errors';
import { authorizeLeadRead, authorizeWorkArtifactSave, authorizeWorkArtifactTarget } from './target-access';
import { authorizeReviewer, canReviewArtifact } from './review-authority';
import { readFieldArtifactExtra } from '@/lib/orders/extra-reads';
import {
  checkExportReplay,
  readRenderedExport,
  refuseWorkArtifactExport,
  registerWorkArtifactExport,
  workArtifactExportStoragePath,
} from './export-storage';
import {
  artifactTargetOf,
  readArtifactForDetail,
  refuseHiddenCoworkerDraft,
  toVisibleArtifactDetail,
} from './detail';
import { isExportableRevision } from './field-visibility';
import {
  WORK_ARTIFACT_STATUSES,
  type SaveWorkArtifactInput,
  type WorkArtifactActionInput,
  type WorkArtifactDetail,
  type WorkArtifactMutationResult,
  type WorkArtifactSaveResult,
  type WorkArtifactStatus,
  type WorkArtifactSummary,
  type WorkArtifactTarget,
} from './types';
import { readWorkArtifacts } from './list-read';

const workArtifactStatusSchema = z.enum(WORK_ARTIFACT_STATUSES);

/** The status a write function returns, or null when its result is not an object with a known status. */
function mutationStatus(data: Json | null): WorkArtifactStatus | null {
  if (!isJsonRecord(data)) return null;
  const status = workArtifactStatusSchema.safeParse(data.status);
  return status.success ? status.data : null;
}

export async function getWorkArtifacts(
  rawTarget: WorkArtifactTarget,
): Promise<{ success: true; artifacts: WorkArtifactSummary[] } | ActionFailure> {
  const parsed = workArtifactTargetSchema.safeParse(rawTarget);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  return readWorkArtifacts(auth.context, parsed.data);
}

async function openArtifactDetail(context: AuthContext, artifactId: string) {
  const admin = createSupabaseAdminClient();
  const opened = await readArtifactForDetail(admin, context, artifactId);
  if (!opened.success) return opened;
  const access = opened.mayWrite
    ? ({ success: true, via: 'work' } as const)
    : await authorizeLeadRead(context, opened.target);
  if (!access.success) return access;
  const hiddenDraft = refuseHiddenCoworkerDraft(context, opened);
  if (hiddenDraft) return hiddenDraft;
  return { ...opened, via: access.via, admin };
}

export async function getWorkArtifactDetail(
  rawArtifactId: string,
  rawAudience: 'viewer' | 'shared-report' = 'viewer',
): Promise<{ success: true; artifact: WorkArtifactDetail } | ActionFailure> {
  const parsedArtifactId = uuidSchema.safeParse(rawArtifactId);
  const audience = z.enum(['viewer', 'shared-report']).safeParse(rawAudience);
  if (!parsedArtifactId.success || !audience.success) return { success: false, error: 'invalid_input' };
  const artifactId = parsedArtifactId.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const opened = await openArtifactDetail(auth.context, artifactId);
  if (!opened.success) return opened;
  const { admin } = opened;
  const orgId = auth.context.orgId;
  const [revisions, actions, lines, defects, changes, documents, sources, extra] = await Promise.all([
    // unpaged-read: one-record — the revisions of one Arbeitsnachweis: one row per save by a person.
    admin
      .from('work_artifact_revisions')
      .select('*')
      .eq('organization_id', orgId)
      .eq('artifact_id', artifactId)
      .order('revision_number', { ascending: false }),
    // unpaged-read: one-record — the review and signature steps of one Arbeitsnachweis, each taken by a person.
    admin
      .from('work_artifact_actions')
      .select('*')
      .eq('organization_id', orgId)
      .eq('artifact_id', artifactId)
      .order('created_at', { ascending: false }),
    // Every revision keeps up to 200 lines of its own, so six saves of a long Aufmaß pass one page.
    readCompleteRows(
      (from, to) =>
        admin
          .from('work_artifact_measurement_lines')
          .select('*, work_artifact_revisions!inner(artifact_id)')
          .eq('organization_id', orgId)
          .eq('work_artifact_revisions.artifact_id', artifactId)
          .order('line_number')
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
    // unpaged-read: one-record — one row per revision of one Arbeitsnachweis (its primary key is revision_id).
    admin
      .from('work_artifact_defect_details')
      .select('*, work_artifact_revisions!inner(artifact_id)')
      .eq('organization_id', orgId)
      .eq('work_artifact_revisions.artifact_id', artifactId),
    // unpaged-read: one-record — one row per revision of one Arbeitsnachweis (its primary key is revision_id).
    admin
      .from('work_artifact_change_details')
      .select('*, work_artifact_revisions!inner(artifact_id)')
      .eq('organization_id', orgId)
      .eq('work_artifact_revisions.artifact_id', artifactId),
    // unpaged-read: one-record — the files linked to one Arbeitsnachweis, each linked or exported by a step of its own.
    admin
      .from('work_artifact_revision_documents')
      .select(
        '*, work_artifact_revisions!inner(artifact_id), ordinary_documents(id, organization_id, deleted_at, category, retention_class, uploaded_by, inventory_goods_receipt_originals(document_id))',
      )
      .eq('organization_id', orgId)
      .eq('work_artifact_revisions.artifact_id', artifactId)
      .order('created_at'),
    // unpaged-read: one-record — the times and materials linked to one Arbeitsnachweis, each linked by a step of its own.
    admin
      .from('work_artifact_revision_sources')
      .select('*, work_artifact_revisions!inner(artifact_id)')
      .eq('organization_id', orgId)
      .eq('work_artifact_revisions.artifact_id', artifactId)
      .order('created_at'),
    opened.artifact.kind === 'change_work' ? readFieldArtifactExtra(orgId, artifactId) : null,
  ]);
  const errors = [revisions, actions, lines, defects, changes, documents, sources].map(({ error }) => error);
  if (errors.some(Boolean)) {
    logReadErrors('getWorkArtifactDetail: read failed', ...errors);
    return { success: false, error: 'work_artifact_load_failed' };
  }
  const canReview = await canReviewArtifact(auth.context, opened, revisions.data ?? [], opened.via);
  // A permission or Nachtrag that could not be read fails the detail, never hides it.
  if (canReview === null || extra === 'load_failed')
    return { success: false, error: 'work_artifact_load_failed' };
  const viewer = { canReview, leadReadOnly: opened.via === 'lead', ...(extra ? { extra } : {}) };
  const detail = toVisibleArtifactDetail(auth.context, opened.artifact, {
    revisions: revisions.data ?? [],
    actions: actions.data ?? [],
    lines: lines.data ?? [],
    defects: defects.data ?? [],
    changes: changes.data ?? [],
    documents: documents.data ?? [],
    audience: opened.via === 'lead' ? 'shared-report' : audience.data,
    sources: sources.data ?? [],
  });
  return { success: true, artifact: { ...viewer, ...detail } };
}

export async function saveWorkArtifact(input: SaveWorkArtifactInput): Promise<WorkArtifactSaveResult> {
  const parsed = saveWorkArtifactSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const access = await authorizeWorkArtifactSave(auth.context, parsed.data);
  if (!access.success) return access;
  const content = toJson({
    ...parsed.data.content,
    measurementLines: parsed.data.content.measurementLines?.map((line) => ({
      ...line,
      quantity: line.quantity.replace(',', '.'),
    })),
  });
  const admin = createSupabaseAdminClient();
  const args = rpcArgs('create_work_artifact_revision', {
    p_organization_id: auth.context.orgId,
    p_actor_id: auth.context.userId,
    p_artifact_id: parsed.data.artifactId,
    p_revision_id: parsed.data.revisionId,
    p_expected_version: parsed.data.expectedVersion ?? 0,
    p_job_id: parsed.data.targetType === 'job' ? parsed.data.targetId : null,
    p_project_id: parsed.data.targetType === 'project' ? parsed.data.targetId : null,
    p_kind: parsed.data.kind,
    p_visibility: parsed.data.visibility,
    p_captured_at: parsed.data.capturedAt,
    p_title: parsed.data.title,
    p_content: content,
    p_corrects_revision_id: parsed.data.correctsRevisionId ?? null,
    p_correction_reason: parsed.data.correctionReason ?? null,
    p_submit: parsed.data.submit,
    p_submit_action_id: parsed.data.submitActionId ?? null,
    p_draft_changed_at: parsed.data.draftChangedAt ?? null,
  });
  const { data, error } = await admin.rpc('create_work_artifact_revision', args);
  const status = mutationStatus(data);
  if (error || !data || typeof data !== 'object' || Array.isArray(data) || !status) {
    return { success: false, error: mapArtifactError(error) };
  }
  revalidateWorkEvidenceViews();
  // A first save opens the report; a submit, first or later, completes it. A replay counts nothing.
  if (data.duplicate !== true) {
    if (!parsed.data.expectedVersion && !parsed.data.correctsRevisionId) {
      captureUsage(auth.context.orgId, 'work_evidence', 'started');
    }
    if (parsed.data.submit) captureUsage(auth.context.orgId, 'work_evidence', 'completed');
  }
  // The authoritative detail after the write, authorized anew like an open: a replay can name an
  // Arbeitsnachweis whose current revision is meanwhile a coworker's hidden draft.
  const saved = await getWorkArtifactDetail(parsed.data.artifactId);
  return {
    success: true,
    artifactId: parsed.data.artifactId,
    version: Number(data.version),
    status,
    data,
    artifact: saved.success ? saved.artifact : null,
  };
}

/**
 * A saved draft sent to review keeps the submit's rule: a recorded answer of
 * the customer names who gave it, how and when (Q13). The answer is read only
 * for a caller who may write the Nachweis, of its current revision, so the
 * refusal tells nobody else what a revision holds; the database keeps no such
 * rule, so a previous build's submit still saves.
 */
async function refuseIncompleteAnswer(
  context: AuthContext,
  input: { artifactId: string; revisionId: string },
): Promise<ActionFailure | null> {
  const admin = createSupabaseAdminClient();
  const opened = await readArtifactForDetail(admin, context, input.artifactId);
  // A missing or foreign Nachweis is the database call's refusal, as for every other action.
  if (!opened.success) return opened.error === 'work_artifact_not_found' ? null : opened;
  if (opened.artifact.kind !== 'change_work') return null;
  if (!opened.mayWrite) return { success: false, error: 'not_authorized' };
  const hiddenDraft = refuseHiddenCoworkerDraft(context, opened);
  if (hiddenDraft) return hiddenDraft;
  // Another revision is refused by the database as not current.
  if (opened.artifact.current_revision_id !== input.revisionId) return null;
  const { data, error } = await loggedRead(
    'recordWorkArtifactAction: work_artifact_change_details read failed',
    admin
      .from('work_artifact_change_details')
      .select('authorization_state, authorized_by, authorization_channel, authorized_on')
      .eq('organization_id', context.orgId)
      .eq('revision_id', input.revisionId)
      .maybeSingle(),
  );
  if (error) return { success: false, error: 'load_failed' };
  const answered = data?.authorization_state === 'authorized' || data?.authorization_state === 'rejected';
  return answered && !(data.authorized_by?.trim() && data.authorization_channel && data.authorized_on)
    ? { success: false, error: 'authorization_facts_required' }
    : null;
}

export async function recordWorkArtifactAction(
  input: WorkArtifactActionInput,
): Promise<WorkArtifactMutationResult> {
  // Customer decisions and signatures go through recordWorkArtifactCustomerDecision, voiding through voidWorkArtifact.
  const parsed = workArtifactActionSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const admin = createSupabaseAdminClient();
  if (parsed.data.actionType === 'review_requested') {
    const answer = await refuseIncompleteAnswer(auth.context, parsed.data);
    if (answer) return answer;
  }
  let responsibilitySnapshot: Json | null = null;
  if (['internal_approved', 'internal_rejected', 'correction_requested'].includes(parsed.data.actionType)) {
    const reviewer = await authorizeReviewer(auth.context, parsed.data);
    if (!reviewer.success) return { success: false, error: reviewer.error };
    responsibilitySnapshot = reviewer.snapshot;
  }
  const { data, error } = await admin.rpc(
    'record_work_artifact_action',
    rpcArgs('record_work_artifact_action', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_artifact_id: parsed.data.artifactId,
      p_revision_id: parsed.data.revisionId,
      p_action_id: parsed.data.actionId,
      p_expected_version: parsed.data.expectedVersion,
      p_action_type: parsed.data.actionType,
      p_reason: parsed.data.reason ?? null,
      p_comment: parsed.data.comment ?? null,
      p_responsibility_snapshot: responsibilitySnapshot,
      p_customer_context: null,
      p_signature_document_id: null,
    }),
  );
  const status = mutationStatus(data);
  if (error || !data || typeof data !== 'object' || Array.isArray(data) || !status) {
    return { success: false, error: mapArtifactError(error) };
  }
  revalidateWorkEvidenceViews();
  // Sending a saved draft to review completes the report, as a save with submit does.
  if (parsed.data.actionType === 'review_requested' && data.duplicate !== true) {
    captureUsage(auth.context.orgId, 'work_evidence', 'completed');
  }
  return {
    success: true,
    artifactId: parsed.data.artifactId,
    version: Number(data.version),
    status,
    data,
  };
}

export async function voidWorkArtifact(input: {
  artifactId: string;
  actionId: string;
  expectedVersion: number;
  reason: string;
}): Promise<WorkArtifactMutationResult> {
  const parsed = voidWorkArtifactSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc('void_work_artifact', {
    p_organization_id: auth.context.orgId,
    p_actor_id: auth.context.userId,
    p_artifact_id: parsed.data.artifactId,
    p_action_id: parsed.data.actionId,
    p_expected_version: parsed.data.expectedVersion,
    p_reason: parsed.data.reason,
  });
  if (error || !data || typeof data !== 'object' || Array.isArray(data)) {
    return { success: false, error: mapArtifactError(error) };
  }
  revalidateWorkEvidenceViews();
  if (data.duplicate !== true) captureUsage(auth.context.orgId, 'work_evidence', 'abandoned');
  return {
    success: true,
    artifactId: parsed.data.artifactId,
    version: Number(data.version),
    status: 'voided',
    data,
  };
}

// A link leaves the artifact's status as it was; the caller reloads the detail.
type WorkArtifactLinkResult = ActionResult<{ artifactId: string; version: number; data: Json }>;

// The result of a link function: the new artifact version.
function linkedArtifactResult(
  artifactId: string,
  rpcResult: { data: Json | null; error: { message?: string } | null },
): WorkArtifactLinkResult {
  const { data, error } = rpcResult;
  if (error || !data || typeof data !== 'object' || Array.isArray(data)) {
    return { success: false, error: mapArtifactError(error) };
  }
  revalidateWorkEvidenceViews();
  return { success: true, artifactId, version: Number(data.version), data };
}

export async function linkWorkArtifactDocument(rawInput: {
  artifactId: string;
  revisionId: string;
  linkId: string;
  expectedVersion: number;
  documentId: string;
  relation: Database['public']['Enums']['work_artifact_document_relation'];
  description?: string;
}): Promise<WorkArtifactLinkResult> {
  const parsed = linkWorkArtifactDocumentSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc(
    'link_work_artifact_document',
    rpcArgs('link_work_artifact_document', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_artifact_id: input.artifactId,
      p_revision_id: input.revisionId,
      p_link_id: input.linkId,
      p_expected_version: input.expectedVersion,
      p_document_id: input.documentId,
      p_relation: input.relation,
      p_description: input.description ?? null,
      p_renderer_version: null,
      p_content_hash: null,
    }),
  );
  return linkedArtifactResult(input.artifactId, { data, error });
}

export async function linkWorkArtifactSource(rawInput: {
  artifactId: string;
  revisionId: string;
  linkId: string;
  expectedVersion: number;
  timeEntryId?: string;
  timeSegmentId?: string;
  inventoryMovementId?: string;
  description?: string;
}): Promise<WorkArtifactLinkResult> {
  const parsed = linkWorkArtifactSourceSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const admin = createSupabaseAdminClient();
  const rpcResult = input.timeSegmentId
    ? await admin.rpc(
        'link_work_artifact_time_segment',
        rpcArgs('link_work_artifact_time_segment', {
          p_organization_id: auth.context.orgId,
          p_actor_id: auth.context.userId,
          p_artifact_id: input.artifactId,
          p_revision_id: input.revisionId,
          p_link_id: input.linkId,
          p_expected_version: input.expectedVersion,
          p_time_segment_id: input.timeSegmentId,
          p_description: input.description ?? null,
        }),
      )
    : await admin.rpc(
        'link_work_artifact_source',
        rpcArgs('link_work_artifact_source', {
          p_organization_id: auth.context.orgId,
          p_actor_id: auth.context.userId,
          p_artifact_id: input.artifactId,
          p_revision_id: input.revisionId,
          p_link_id: input.linkId,
          p_expected_version: input.expectedVersion,
          p_time_entry_id: input.timeEntryId ?? null,
          p_inventory_movement_id: input.inventoryMovementId ?? null,
          p_description: input.description ?? null,
        }),
      );
  return linkedArtifactResult(input.artifactId, rpcResult);
}

export async function fulfillInstructionEvidence(rawInput: {
  fulfillmentId: string;
  evidenceRequirementId: string;
  documentId?: string;
  artifactRevisionId?: string;
  note?: string;
}): Promise<{ success: true } | ActionFailure> {
  const parsed = fulfillInstructionEvidenceSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const admin = createSupabaseAdminClient();
  const { error } = await admin.rpc(
    'fulfill_instruction_evidence',
    rpcArgs('fulfill_instruction_evidence', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_fulfillment_id: input.fulfillmentId,
      p_evidence_requirement_id: input.evidenceRequirementId,
      p_document_id: input.documentId ?? null,
      p_artifact_revision_id: input.artifactRevisionId ?? null,
      p_note: input.note ?? null,
    }),
  );
  if (error) return { success: false, error: mapArtifactError(error) };
  revalidateWorkEvidenceViews();
  return { success: true };
}

export async function removeInstructionEvidenceFulfillment(rawInput: {
  fulfillmentId: string;
  expectedVersion: number;
  reason: string;
}): Promise<{ success: true } | ActionFailure> {
  const parsed = removeInstructionEvidenceFulfillmentSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const { error } = await createSupabaseAdminClient().rpc('remove_instruction_evidence_fulfillment', {
    p_organization_id: auth.context.orgId,
    p_actor_id: auth.context.userId,
    p_fulfillment_id: input.fulfillmentId,
    p_expected_version: input.expectedVersion,
    p_reason: input.reason,
  });
  if (error) return { success: false, error: mapArtifactError(error) };
  revalidateWorkEvidenceViews();
  return { success: true };
}

/** Deletes the caller's reserved signature upload that no artifact uses, with its audit event. */
export async function discardUnlinkedWorkArtifactSignature(
  documentId: string,
): Promise<{ success: true } | ActionFailure> {
  if (!uuidSchema.safeParse(documentId).success) return { success: false, error: 'invalid_input' };
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const result = await discardSignatureUpload(auth.context, documentId);
  if (!result.success)
    return result.error === 'document_retained'
      ? { success: false, error: 'work_artifact_signature_cleanup_failed' }
      : result;
  if (result.storagePath)
    await discardStorageObjects({ organizationId: auth.context.orgId, paths: [result.storagePath] });
  revalidateWorkEvidenceViews();
  return { success: true };
}

/**
 * Who may export: the detail admits the work's lead to read, but an export
 * stays with who may write the work's evidence, and a project-level export,
 * which writes a project document and its link, with a manager.
 */
async function authorizeExport(
  context: AuthContext,
  artifact: WorkArtifactDetail,
): Promise<ActionResult<object, string>> {
  const target = artifactTargetOf(artifact);
  if (!target) return { success: false, error: 'work_artifact_not_found' };
  const access = await authorizeWorkArtifactTarget(context, target);
  if (!access.success) return access;
  if (artifact.project_id && !context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  return { success: true };
}

const exportWorkArtifactSchema = z.object({
  artifactId: uuidSchema,
  expectedVersion: z.number().int().nonnegative(),
  linkId: uuidSchema,
  actionId: uuidSchema,
  documentId: uuidSchema,
});

export async function exportWorkArtifact(
  rawInput: z.input<typeof exportWorkArtifactSchema>,
): Promise<WorkArtifactMutationResult & { documentId?: string }> {
  const parsed = exportWorkArtifactSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  const detailResult = await getWorkArtifactDetail(input.artifactId, 'shared-report');
  if (!detailResult.success) return detailResult;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const artifact = detailResult.artifact;
  const exportAccess = await authorizeExport(auth.context, artifact);
  if (!exportAccess.success) return exportAccess;
  const revisionId = artifact.current_revision_id;
  const currentRevision = artifact.revisions.find((revision) => revision.id === revisionId);
  if (!revisionId || !currentRevision || artifact.version !== input.expectedVersion) {
    return { success: false, error: 'work_artifact_stale_version' };
  }
  // Refused before the object is stored; export_work_artifact refuses it as well.
  if (!isExportableRevision(currentRevision))
    return { success: false, error: 'work_artifact_export_requires_customer_visibility' };
  const exportFile = buildWorkArtifactExport(artifact);
  const { bytes } = exportFile;
  const admin = createSupabaseAdminClient();
  const existing = await readRenderedExport(admin, auth.context.orgId, revisionId, exportFile);
  if (existing.error) return { success: false, error: 'load_failed' };
  if (existing.data) {
    const refusal = await checkExportReplay(admin, auth.context, existing.data.document_id);
    if (refusal) return refusal;
    return {
      success: true,
      artifactId: artifact.id,
      version: artifact.version,
      status: artifact.status,
      documentId: existing.data.document_id,
    };
  }
  const storagePath = workArtifactExportStoragePath(auth.context.orgId, revisionId, exportFile);
  try {
    await putStorageObject({
      organizationId: auth.context.orgId,
      path: storagePath,
      body: bytes,
      contentType: 'text/html; charset=utf-8',
    });
  } catch (storageError) {
    logError('Failed to store the work artifact export', storageError);
    return { success: false, error: 'work_artifact_export_failed' };
  }
  const { data, error } = await registerWorkArtifactExport(admin, {
    organizationId: auth.context.orgId,
    actorId: auth.context.userId,
    artifactId: artifact.id,
    revisionId,
    input,
    storagePath,
    exportFile,
  });
  const status = mutationStatus(data);
  if (error || !isJsonRecord(data) || !status) {
    return refuseWorkArtifactExport(auth.context.orgId, storagePath, error);
  }
  // A concurrent export of the same content committed first; its document owns another object.
  if (data.duplicate === true) {
    await discardStorageObjects({ organizationId: auth.context.orgId, paths: [storagePath] });
    const refusal = await checkExportReplay(admin, auth.context, String(data.documentId));
    if (refusal) return refusal;
  }
  revalidateWorkEvidenceViews();
  return {
    success: true,
    artifactId: artifact.id,
    version: Number(data.version),
    status,
    data,
    documentId: String(data.documentId),
  };
}
