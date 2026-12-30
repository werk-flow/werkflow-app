'use server';

import { randomUUID } from 'node:crypto';
import { loggedRead } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import { uuidSchema } from '@/lib/validation/uuid';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { ActionFailure } from '@/lib/action-result';
import { authenticateAndAuthorize } from '@/lib/jobs/auth';
import { resolveSelfServiceContext } from '@/lib/org/self-service-context';
import { getResponsibilitiesStrandedByMemberRemoval } from '@/lib/responsibilities/server';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import type { Json } from '@werkflow/database-types';
import { createSignedUploadUrl } from '@/lib/storage/r2';
import {
  acceptPersonnelUpload,
  discardRegisteredPersonnelUpload,
  discardRefusedPersonnelUpload,
  discardStagedPersonnelUpload,
  readPersonnelUploadOwner,
} from './upload-storage';
import { DOCUMENT_MAX_FILE_SIZE_BYTES, DOCUMENT_STORAGE_BUCKET } from '@/lib/documents/types';
import { buildDocumentStoragePath } from '@/lib/documents/storage-path';
import {
  accessTransitionInputSchema,
  acknowledgeDocumentInputSchema,
  acknowledgeRequirementInputSchema,
  createOnboardingPlanInputSchema,
  employmentTransitionInputSchema,
  personnelDocumentUploadInputSchema,
  personnelDocumentUploadCleanupInputSchema,
  personnelDocumentUploadTicketInputSchema,
  personnelDocumentReleaseInputSchema,
  isSelfConfirmableRequirement,
  mayManageAccessClass,
  type PersonnelDocumentAccessClass,
  type PersonnelDocumentEvidenceState,
} from './lifecycle';
import {
  hashRequest,
  lifecycleFailureCode,
  revalidatePersonnel,
  type LifecycleResult,
} from './lifecycle-results';
import {
  documentFileSchema,
  toAccessView,
  toEmploymentView,
  toManagerDocuments,
  toPlanViews,
  toRequirement,
  toTemplateSummaries,
  type PersonnelLifecycleAccess,
  type PersonnelLifecycleEmployment,
  type PersonnelOnboardingPlanView,
  type PersonnelLifecycleRequirement,
  type PersonnelOnboardingTemplateSummary,
  type ProtectedPersonnelDocument,
} from './lifecycle-rows';
import { createUploadCleanupToken, isValidUploadCleanupToken } from './upload-cleanup-token';
import { defaultHandoverFrom, type OpenWorkJob } from './open-work';
import { readOpenWork } from './open-work-reads';
import {
  lifecycleSteps,
  readAccessLifecycle,
  readEmploymentLifecycle,
  readLoginState,
  refuseUnfitAccessStep,
  refuseUnfitEmploymentStep,
  type PersonnelLifecycleSteps,
} from './lifecycle-step-reads';
import { hasOpenAccessBlocker } from './lifecycle-steps';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { accessEndDatesByRecord } from '@/lib/planning/availability';
import { canAdminister } from '@/lib/org/can-administer';

type TransitionInventory = {
  openWork: OpenWorkJob[];
  strandedResponsibilities: string[];
};

export type PersonnelLifecycleView = {
  employeeRecordId: string;
  userId: string | null;
  access: PersonnelLifecycleAccess;
  employment: PersonnelLifecycleEmployment;
  plans: PersonnelOnboardingPlanView[];
  templates: PersonnelOnboardingTemplateSummary[];
  documents: ProtectedPersonnelDocument[];
  transitionInventory: TransitionInventory;
  /** The access and employment steps that fit the person's current state, preselected step first. */
  steps: PersonnelLifecycleSteps;
  /** The first Berlin date a handover moves visits from, by the exit and the access end. */
  handoverFrom: string;
};

function readPublishedTemplates(admin: AdminClient, organizationId: string) {
  return admin
    .from('personnel_onboarding_templates')
    .select(
      'id, name, description, state, current_version_number, version, personnel_onboarding_template_versions!inner(id, version_number)',
    )
    .eq('organization_id', organizationId)
    .eq('state', 'published');
}

async function requireManagerRecord(employeeRecordId: string): Promise<
  | {
      success: true;
      admin: AdminClient;
      organizationId: string;
      actorId: string;
      userId: string | null;
      entryDate: string | null;
      exitDate: string | null;
      role: 'admin' | 'buero';
    }
  | ActionFailure
> {
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const role = canDoOfficeWork(auth.context.role) ? auth.context.role : null;
  if (!auth.context.isManagerOrAbove || !role) {
    return { success: false, error: 'not_authorized' };
  }
  const admin = createSupabaseAdminClient();
  const { data: employee, error: employeeError } = await loggedRead(
    'requireManagerRecord: employee_records read failed',
    admin
      .from('employee_records')
      .select('id, user_id, entry_date, exit_date')
      .eq('id', employeeRecordId)
      .eq('organization_id', auth.context.orgId)
      .maybeSingle(),
  );
  if (employeeError) return { success: false, error: 'load_failed' };
  if (!employee) return { success: false, error: 'record_not_found' };
  return {
    success: true,
    admin,
    organizationId: auth.context.orgId,
    actorId: auth.context.userId,
    userId: employee.user_id,
    entryDate: employee.entry_date,
    exitDate: employee.exit_date,
    role,
  };
}

async function getSelfContext(): Promise<
  | {
      success: true;
      admin: AdminClient;
      organizationId: string;
      actorId: string;
      employeeRecordId: string;
      prestart: boolean;
    }
  | ActionFailure
> {
  const caller = await resolveSelfServiceContext();
  if (!caller.success) return caller;
  const { orgId, userId, prestart } = caller.context;
  const admin = createSupabaseAdminClient();
  const { data: employee, error: employeeError } = await loggedRead(
    'getSelfContext: employee_records read failed',
    admin
      .from('employee_records')
      .select('id')
      .eq('organization_id', orgId)
      .eq('user_id', userId)
      .maybeSingle(),
  );
  if (employeeError) return { success: false, error: 'load_failed' };
  if (!employee) return { success: false, error: 'record_not_found' };
  return {
    success: true,
    admin,
    organizationId: orgId,
    actorId: userId,
    employeeRecordId: employee.id,
    prestart,
  };
}

export async function getPersonnelLifecycle(
  employeeRecordIdInput: string,
): Promise<LifecycleResult<PersonnelLifecycleView>> {
  const parsedEmployeeRecordId = uuidSchema.safeParse(employeeRecordIdInput);
  if (!parsedEmployeeRecordId.success) return { success: false, error: 'invalid_input' };
  const employeeRecordId = parsedEmployeeRecordId.data;
  const context = await requireManagerRecord(employeeRecordId);
  if (!context.success) return context;
  const { admin, organizationId, userId, role } = context;
  // unpaged-read: one-record — one person's personnel documents, each filed by hand.
  const documentsQuery = admin
    .from('personnel_documents')
    .select(
      '*, documents!inner(id, display_name, current_version_number, deleted_at), personnel_document_releases(document_version_number, revoked_at)',
    )
    .eq('employee_record_id', employeeRecordId)
    .eq('organization_id', organizationId)
    .order('updated_at', { ascending: false });
  const authorizedDocumentsQuery = canAdminister(role)
    ? documentsQuery
    : documentsQuery.eq('access_class', 'personnel_standard');
  const [access, employment, loginState, plans, requirements, documents, templates, inventory] =
    await Promise.all([
      readAccessLifecycle(admin, organizationId, employeeRecordId),
      readEmploymentLifecycle(admin, organizationId, employeeRecordId),
      readLoginState(admin, organizationId, userId),
      // unpaged-read: one-record — one person's onboarding plans, each started by hand.
      admin
        .from('personnel_onboarding_plans')
        .select('*')
        .eq('employee_record_id', employeeRecordId)
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false }),
      // unpaged-read: one-record — the items of one person's onboarding plans; a template gives a plan at most 50.
      admin
        .from('personnel_onboarding_requirements')
        .select('*')
        .eq('employee_record_id', employeeRecordId)
        .eq('organization_id', organizationId)
        .order('sort_order'),
      authorizedDocumentsQuery,
      readPublishedTemplates(admin, organizationId),
      loadTransitionInventory({ ...context, employeeRecordId }),
    ]);
  const failed = [access, employment, loginState, plans, requirements, documents, templates].find(
    (result) => result.error,
  );
  if (failed?.error) {
    logError('Failed to load personnel lifecycle', failed.error);
    return { success: false, error: 'load_failed' };
  }
  if (!inventory || !loginState.data) return { success: false, error: 'load_failed' };
  const requirementViews = (requirements.data ?? []).map(toRequirement);

  return {
    success: true,
    data: {
      employeeRecordId,
      userId,
      access: toAccessView(access.data),
      employment: toEmploymentView(employment.data),
      plans: toPlanViews(plans.data ?? [], requirementViews),
      templates: toTemplateSummaries(templates.data ?? []),
      documents: toManagerDocuments(documents.data ?? [], role),
      transitionInventory: inventory,
      steps: lifecycleSteps({
        access: access.data,
        employment: employment.data,
        login: loginState.data,
        hasAccessBlocker: hasOpenAccessBlocker(requirementViews),
        entryDate: context.entryDate,
        exitDate: context.exitDate,
      }),
      handoverFrom: defaultHandoverFrom({
        exitDate: context.exitDate,
        accessEndDate:
          accessEndDatesByRecord([
            { id: employeeRecordId, personnel_access_lifecycles: access.data ? [access.data] : [] },
          ]).get(employeeRecordId) ?? null,
        today: getBusinessTodayIso(),
      }),
    },
  };
}

export async function setPersonnelAccessTransition(
  input: unknown,
): Promise<LifecycleResult<{ lifecycleId: string }>> {
  const parsed = accessTransitionInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await requireManagerRecord(parsed.data.employeeRecordId);
  if (!context.success) return context;
  if (!canAdminister(context.role)) return { success: false, error: 'not_authorized' };
  const request = parsed.data;
  const unfit = await refuseUnfitAccessStep(context, request);
  if (unfit) return unfit;
  const { data, error } = await context.admin.rpc('set_personnel_access_transition', {
    p_actor_id: context.actorId,
    p_organization_id: context.organizationId,
    p_employee_record_id: request.employeeRecordId,
    p_expected_version: request.expectedVersion,
    p_transition_kind: request.transitionKind,
    p_effective_at: request.effectiveAt,
    p_reason: request.reason,
    p_operation_id: request.operationId,
    p_request_hash: hashRequest(request),
  });
  if (error || !data) return { success: false, error: lifecycleFailureCode(error) };
  revalidatePersonnel();
  return { success: true, data: { lifecycleId: data } };
}

/** The person's open work and the responsibilities only they hold; null when a read fails. */
async function loadTransitionInventory(context: {
  admin: AdminClient;
  organizationId: string;
  employeeRecordId: string;
  userId: string | null;
}): Promise<TransitionInventory | null> {
  const { userId } = context;
  const [openWork, strandedResponsibilities] = await Promise.all([
    readOpenWork(context.admin, context.organizationId, {
      employeeRecordId: context.employeeRecordId,
      userId,
    }),
    userId
      ? getResponsibilitiesStrandedByMemberRemoval({ organizationId: context.organizationId, userId })
      : [],
  ]);
  if (!openWork || !strandedResponsibilities) return null;
  return { openWork, strandedResponsibilities };
}

export async function setPersonnelEmploymentTransition(
  input: unknown,
): Promise<LifecycleResult<{ lifecycleId: string }>> {
  const parsed = employmentTransitionInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await requireManagerRecord(parsed.data.employeeRecordId);
  if (!context.success) return context;
  if (!canAdminister(context.role)) return { success: false, error: 'not_authorized' };
  const request = parsed.data;
  const unfit = await refuseUnfitEmploymentStep(context, request);
  if (unfit) return unfit;
  // What stays open is recorded with the transition; it becomes the planners' task, never a block.
  const inventory = await loadTransitionInventory({ ...context, employeeRecordId: request.employeeRecordId });
  if (!inventory) return { success: false, error: 'load_failed' };
  const unresolvedWork: Json = [
    ...inventory.openWork.map((job) => ({ kind: 'job_assignment', id: job.jobId, label: job.label })),
    ...inventory.strandedResponsibilities.map((responsibility) => ({
      kind: 'responsibility',
      id: responsibility,
    })),
  ];
  const { data, error } = await context.admin.rpc('set_personnel_employment_transition', {
    p_actor_id: context.actorId,
    p_organization_id: context.organizationId,
    p_employee_record_id: request.employeeRecordId,
    p_expected_version: request.expectedVersion,
    p_transition_kind: request.transitionKind,
    p_effective_on: request.effectiveOn,
    p_reason: request.reason,
    p_unresolved_work: unresolvedWork,
    p_operation_id: request.operationId,
    // The caller's request alone: an identical retry gets the stored result although the open work changed since.
    p_request_hash: hashRequest(request),
  });
  if (error || !data) return { success: false, error: lifecycleFailureCode(error) };
  revalidatePersonnel();
  return { success: true, data: { lifecycleId: data } };
}

export async function createPersonnelOnboardingPlan(
  input: unknown,
): Promise<LifecycleResult<{ planId: string }>> {
  const parsed = createOnboardingPlanInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await requireManagerRecord(parsed.data.employeeRecordId);
  if (!context.success) return context;
  const request = parsed.data;
  const { data, error } = await context.admin.rpc(
    'create_personnel_onboarding_plan',
    rpcArgs('create_personnel_onboarding_plan', {
      p_actor_id: context.actorId,
      p_organization_id: context.organizationId,
      p_employee_record_id: request.employeeRecordId,
      p_template_version_id: request.templateVersionId,
      p_name: request.name,
      p_target_start_date: request.targetStartDate,
      p_operation_id: request.operationId,
      p_request_hash: hashRequest(request),
    }),
  );
  if (error || !data) return { success: false, error: lifecycleFailureCode(error) };
  revalidatePersonnel();
  return { success: true, data: { planId: data } };
}

export async function setPersonnelDocumentRelease(
  input: unknown,
): Promise<LifecycleResult<{ releaseId: string }>> {
  const parsed = personnelDocumentReleaseInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await requireManagerRecord(parsed.data.employeeRecordId);
  if (!context.success) return context;
  const request = parsed.data;
  const { data, error } = await context.admin.rpc(
    'set_personnel_document_release',
    rpcArgs('set_personnel_document_release', {
      p_actor_id: context.actorId,
      p_organization_id: context.organizationId,
      p_personnel_document_id: request.personnelDocumentId,
      p_document_version_number: request.documentVersionNumber,
      p_release: request.release,
      p_reason: request.reason,
      p_operation_id: request.operationId,
      p_request_hash: hashRequest(request),
    }),
  );
  if (error || !data) return { success: false, error: lifecycleFailureCode(error) };
  revalidatePersonnel();
  return { success: true, data: { releaseId: data } };
}

type PersonnelUploadActor = {
  success: true;
  admin: AdminClient;
  organizationId: string;
  actorId: string;
};

/**
 * Who may upload a personnel document: an Admin for any access class, Büro
 * for standard files, and everyone, Büro included, for their own health
 * evidence. A failed read says nothing about the permission.
 */
async function requirePersonnelUploadActor(request: {
  employeeRecordId: string;
  accessClass: PersonnelDocumentAccessClass;
}): Promise<PersonnelUploadActor | ActionFailure> {
  const manager = await requireManagerRecord(request.employeeRecordId);
  if (!manager.success && manager.error === 'load_failed') return manager;
  if (manager.success) {
    const allowed =
      mayManageAccessClass(request.accessClass, canAdminister(manager.role)) ||
      (request.accessClass === 'health_evidence' && manager.userId === manager.actorId);
    return allowed ? manager : { success: false, error: 'not_authorized' };
  }
  const self = await getSelfContext();
  if (!self.success && self.error === 'load_failed') return self;
  if (
    !self.success ||
    self.employeeRecordId !== request.employeeRecordId ||
    request.accessClass !== 'health_evidence'
  ) {
    return { success: false, error: 'not_authorized' };
  }
  return self;
}

export type OwnPersonnelActions = {
  organizationId: string;
  employeeRecordId: string;
  prestart: boolean;
  requirements: PersonnelLifecycleRequirement[];
  documents: ProtectedPersonnelDocument[];
};

export async function getOwnPersonnelActions(): Promise<LifecycleResult<OwnPersonnelActions>> {
  const context = await getSelfContext();
  if (!context.success) return context;
  const [requirementsResult, documentsResult] = await Promise.all([
    // unpaged-read: one-record — the open items of the caller's own onboarding plans; a template gives a plan at most 50.
    context.admin
      .from('personnel_onboarding_requirements')
      .select('*')
      .eq('employee_record_id', context.employeeRecordId)
      .eq('organization_id', context.organizationId)
      .in('state', ['missing', 'pending', 'blocked'])
      .order('due_date', { ascending: true, nullsFirst: false }),
    // unpaged-read: one-record — the released documents of the caller's own personnel record, each filed by hand.
    context.admin
      .from('personnel_documents')
      .select(
        '*, documents!inner(id, display_name, current_version_number, deleted_at), personnel_document_releases!inner(document_version_number, revoked_at)',
      )
      .eq('employee_record_id', context.employeeRecordId)
      .eq('organization_id', context.organizationId),
  ]);
  if (requirementsResult.error || documentsResult.error) {
    logError('Failed to load own personnel actions', requirementsResult.error ?? documentsResult.error);
    return { success: false, error: 'load_failed' };
  }
  const documents = (documentsResult.data ?? []).flatMap((document) => {
    const parsedFile = documentFileSchema.safeParse(document.documents);
    if (!parsedFile.success) return [];
    const file = parsedFile.data;
    const releases = document.personnel_document_releases;
    const released = releases.some(
      (release) =>
        release.document_version_number === file.current_version_number && release.revoked_at === null,
    );
    return released && file.deleted_at === null
      ? [
          {
            id: document.id,
            documentId: file.id,
            displayName: file.display_name,
            documentType: document.document_type,
            accessClass: document.access_class,
            evidenceState: document.evidence_state,
            validUntil: document.valid_until,
            currentVersionNumber: file.current_version_number,
            releasedToEmployee: true,
            deletedAt: file.deleted_at,
            version: document.version,
          },
        ]
      : [];
  });
  return {
    success: true,
    data: {
      organizationId: context.organizationId,
      employeeRecordId: context.employeeRecordId,
      prestart: context.prestart,
      requirements: (requirementsResult.data ?? []).map(toRequirement),
      documents,
    },
  };
}

export async function acknowledgePersonnelRequirement(
  input: unknown,
): Promise<LifecycleResult<{ acknowledgementId: string }>> {
  const parsed = acknowledgeRequirementInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await getSelfContext();
  if (!context.success) return context;
  const request = parsed.data;
  const { data: requirement, error: requirementError } = await loggedRead(
    'acknowledgePersonnelRequirement: requirement read failed',
    context.admin
      .from('personnel_onboarding_requirements')
      .select('requirement_type')
      .eq('id', request.requirementId)
      .eq('organization_id', context.organizationId)
      .eq('employee_record_id', context.employeeRecordId)
      .maybeSingle(),
  );
  if (requirementError) return { success: false, error: 'load_failed' };
  if (!requirement) return { success: false, error: 'requirement_not_found' };
  if (!isSelfConfirmableRequirement(requirement.requirement_type)) {
    return { success: false, error: 'not_authorized' };
  }
  const { data, error } = await context.admin.rpc(
    'acknowledge_personnel_item',
    rpcArgs('acknowledge_personnel_item', {
      p_actor_id: context.actorId,
      p_organization_id: context.organizationId,
      p_acknowledgement_kind: 'requirement_completed',
      p_personnel_document_id: null,
      p_document_version_number: null,
      p_requirement_id: request.requirementId,
      p_requirement_version: request.requirementVersion,
      p_statement: request.statement,
      p_operation_id: request.operationId,
      p_request_hash: hashRequest(request),
    }),
  );
  if (error || !data) return { success: false, error: lifecycleFailureCode(error) };
  revalidatePersonnel();
  return { success: true, data: { acknowledgementId: data } };
}

export async function acknowledgePersonnelDocument(
  input: unknown,
): Promise<LifecycleResult<{ acknowledgementId: string }>> {
  const parsed = acknowledgeDocumentInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await getSelfContext();
  if (!context.success) return context;
  const request = parsed.data;
  const { data, error } = await context.admin.rpc(
    'acknowledge_personnel_item',
    rpcArgs('acknowledge_personnel_item', {
      p_actor_id: context.actorId,
      p_organization_id: context.organizationId,
      p_acknowledgement_kind: 'document_received',
      p_personnel_document_id: request.personnelDocumentId,
      p_document_version_number: request.documentVersionNumber,
      p_requirement_id: null,
      p_requirement_version: null,
      p_statement: request.statement,
      p_operation_id: request.operationId,
      p_request_hash: hashRequest(request),
    }),
  );
  if (error || !data) return { success: false, error: lifecycleFailureCode(error) };
  revalidatePersonnel();
  return { success: true, data: { acknowledgementId: data } };
}

export type PersonnelLifecycleManifest = {
  generatedAt: string;
  employeeRecordId: string;
  access: PersonnelLifecycleView['access'];
  employment: PersonnelLifecycleView['employment'];
  onboarding: PersonnelLifecycleView['plans'];
  protectedDocuments: Array<{
    documentType: string;
    accessClass: PersonnelDocumentAccessClass;
    evidenceState: PersonnelDocumentEvidenceState;
    validUntil: string | null;
    currentVersionNumber: number;
    releasedToEmployee: boolean;
  }>;
  transitionInventory: PersonnelLifecycleView['transitionInventory'];
  limitations: string[];
};

export async function exportPersonnelLifecycleManifest(
  employeeRecordIdInput: string,
): Promise<LifecycleResult<PersonnelLifecycleManifest>> {
  const parsedEmployeeRecordId = uuidSchema.safeParse(employeeRecordIdInput);
  if (!parsedEmployeeRecordId.success) return { success: false, error: 'invalid_input' };
  const employeeRecordId = parsedEmployeeRecordId.data;
  const context = await requireManagerRecord(employeeRecordId);
  if (!context.success) return context;
  if (!canAdminister(context.role)) return { success: false, error: 'not_authorized' };
  const lifecycle = await getPersonnelLifecycle(employeeRecordId);
  if (!lifecycle.success) return { success: false, error: lifecycle.error };
  return {
    success: true,
    data: {
      generatedAt: new Date().toISOString(),
      employeeRecordId,
      access: lifecycle.data.access,
      employment: lifecycle.data.employment,
      onboarding: lifecycle.data.plans,
      protectedDocuments: lifecycle.data.documents.map((document) => ({
        documentType: document.documentType,
        accessClass: document.accessClass,
        evidenceState: document.evidenceState,
        validUntil: document.validUntil,
        currentVersionNumber: document.currentVersionNumber,
        releasedToEmployee: document.releasedToEmployee,
      })),
      transitionInventory: lifecycle.data.transitionInventory,
      limitations: [
        'Dieser Arbeitsstand ist keine unveränderliche Aufbewahrungsakte.',
        'Dateiinhalte werden nicht in das Manifest kopiert.',
        'Gesetzliche Aufbewahrungsfristen und Legal Hold sind nicht bewertet.',
      ],
    },
  };
}

export async function createPersonnelDocumentUploadTicket(input: {
  employeeRecordId: string;
  fileName: string;
  fileSizeBytes: number;
  mimeType?: string | null;
  accessClass: PersonnelDocumentAccessClass;
  operationId: string;
}): Promise<
  LifecycleResult<{ documentId: string; storagePath: string; uploadUrl: string; cleanupToken: string }>
> {
  const parsed = personnelDocumentUploadTicketInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const request = parsed.data;
  if (request.fileSizeBytes > DOCUMENT_MAX_FILE_SIZE_BYTES)
    return { success: false, error: 'file_too_large' };
  const actor = await requirePersonnelUploadActor(request);
  if (!actor.success) return actor;
  const { organizationId, actorId } = actor;
  const documentId = randomUUID();
  const storagePath = buildDocumentStoragePath({ organizationId, documentId, fileName: request.fileName });
  try {
    const cleanupToken = createUploadCleanupToken({
      actorId,
      organizationId,
      employeeRecordId: request.employeeRecordId,
      documentId,
      fileName: request.fileName,
      accessClass: request.accessClass,
      operationId: request.operationId,
    });
    const uploadUrl = await createSignedUploadUrl({
      organizationId,
      path: storagePath,
      contentType: request.mimeType || 'application/octet-stream',
    });
    return { success: true, data: { documentId, storagePath, uploadUrl, cleanupToken } };
  } catch (error) {
    logError('Failed to create personnel document upload ticket', error);
    return { success: false, error: 'ticket_failed' };
  }
}

export async function cleanupPersonnelDocumentUpload(input: unknown): Promise<LifecycleResult> {
  const parsed = personnelDocumentUploadCleanupInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const request = parsed.data;
  const context = await requirePersonnelUploadActor(request);
  if (!context.success) return context;
  const storagePath = buildDocumentStoragePath({
    organizationId: context.organizationId,
    documentId: request.documentId,
    fileName: request.fileName,
  });
  if (
    !isValidUploadCleanupToken(request.cleanupToken, {
      actorId: context.actorId,
      organizationId: context.organizationId,
      employeeRecordId: request.employeeRecordId,
      documentId: request.documentId,
      fileName: request.fileName,
      accessClass: request.accessClass,
      operationId: request.operationId,
    })
  )
    return { success: false, error: 'not_authorized' };
  const upload = {
    admin: context.admin,
    organizationId: context.organizationId,
    documentId: request.documentId,
    storagePath,
  };
  // The cleanup removes only the staging object, so even a read taken before a
  // concurrent finalize committed cannot remove the copy that finalize registers.
  const owner = await readPersonnelUploadOwner(
    upload,
    'cleanupPersonnelDocumentUpload: documents read failed',
  );
  if (owner === undefined) return { success: false, error: 'load_failed' };
  await discardStagedPersonnelUpload(upload);
  if (owner) return { success: true };
  const { error: auditError } = await context.admin.from('document_audit_events').insert({
    organization_id: context.organizationId,
    actor_id: context.actorId,
    event_type: 'storage_cleanup',
    event_payload: {
      documentId: request.documentId,
      reason: 'unfinalized_personnel_upload',
    },
  });
  if (auditError) {
    logError('Failed to record personnel upload cleanup event', auditError);
  }
  return { success: true };
}

export async function finalizePersonnelDocumentUpload(
  input: unknown,
): Promise<LifecycleResult<{ documentId: string }>> {
  const parsed = personnelDocumentUploadInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const request = parsed.data;
  const context = await requirePersonnelUploadActor(request);
  if (!context.success) return context;
  const storagePath = buildDocumentStoragePath({
    organizationId: context.organizationId,
    documentId: request.documentId,
    fileName: request.fileName,
  });
  if (
    !isValidUploadCleanupToken(request.cleanupToken, {
      actorId: context.actorId,
      organizationId: context.organizationId,
      employeeRecordId: request.employeeRecordId,
      documentId: request.documentId,
      fileName: request.fileName,
      accessClass: request.accessClass,
      operationId: request.operationId,
    })
  )
    return { success: false, error: 'not_authorized' };
  const upload = {
    admin: context.admin,
    organizationId: context.organizationId,
    documentId: request.documentId,
    storagePath,
  };
  const head = await acceptPersonnelUpload(upload);
  if (!head.success) return head;
  const { data, error } = await context.admin.rpc(
    'finalize_personnel_document_metadata',
    rpcArgs('finalize_personnel_document_metadata', {
      p_actor_id: context.actorId,
      p_organization_id: context.organizationId,
      p_employee_record_id: request.employeeRecordId,
      p_document_id: request.documentId,
      p_storage_bucket: DOCUMENT_STORAGE_BUCKET,
      p_storage_path: head.storagePath,
      p_original_file_name: request.fileName,
      p_display_name: request.fileName,
      p_category: 'other',
      p_mime_type: head.contentType || 'application/octet-stream',
      p_size_bytes: head.sizeBytes,
      p_document_type: request.documentType,
      p_access_class: request.accessClass,
      p_evidence_state: request.evidenceState,
      p_valid_until: request.validUntil,
      p_operation_id: request.operationId,
      p_request_hash: hashRequest(request),
    }),
  );
  if (error || !data) {
    await discardRefusedPersonnelUpload(upload, head, error);
    return { success: false, error: lifecycleFailureCode(error) };
  }
  await discardRegisteredPersonnelUpload(upload, head);
  revalidatePersonnel();
  return { success: true, data: { documentId: data } };
}
