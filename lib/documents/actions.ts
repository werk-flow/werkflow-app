'use server';

import type { ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import type { Job } from '@/lib/jobs/types';
import { logError } from '@/lib/logging';
import { getOrgMembersForUser } from '@/lib/members/queries';
import { createSignedDownloadUrl } from '@/lib/storage/r2';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { uuidSchema } from '@/lib/validation/uuid';
import {
  ensureClientManagerAccess,
  ensureEmployeeManagerAccess,
  ensureEquipmentManagerAccess,
  ensureJobAccess,
  ensureMaintenanceCoverageManagerAccess,
  ensureProjectManagerAccess,
  ensureProjectWorkAccess,
  ensureRequestManagerAccess,
  ensureServiceCaseManagerAccess,
  getAuthorizedDocument,
  getAuthorizedDocumentContext,
  getDeletedDocumentForManager,
  getDocumentWithHistory,
  getManageableDocument,
  refuseEarlyDeletion,
  refuseFiledDocument,
  requireManager,
} from './access';
import {
  attachableDocumentsInputSchema,
  INVALID_INPUT,
  linkDocumentsToTargetInputSchema,
  parseActionInput,
  projectOverviewJobsSchema,
  signedUrlOptionsSchema,
  unlinkDocumentInputSchema,
  updateDocumentLinksInputSchema,
  updateDocumentOriginInputSchema,
  updateDocumentRetentionInputSchema,
  type AttachableDocumentsInput,
  type UnlinkDocumentInput,
  type UpdateDocumentOriginInput,
  type UpdateDocumentRetentionInput,
} from './action-schemas';
import { fileDocumentOriginal } from './filing';
import {
  documentRowsFromOrdinaryView,
  hydrateDocumentAuditEvents,
  hydrateDocumentsOrNull,
  hydrateDocumentVersions,
  hydrateWrittenDocument,
} from './hydration';
import { linkDocumentToTarget, singleLinkTarget, writeDocumentLinks, type DocumentLinkTarget } from './links';
import { applyDocumentSearch, readLinkedDocuments, type DocumentLinkColumn } from './reads';
import type {
  DocumentDetailsResult,
  DocumentEmployee,
  DocumentListResult,
  DocumentMutationResult,
  DocumentResult,
  LinkDocumentsToTargetInput,
  LinkDocumentsToTargetResult,
  ProjectDocumentsOverviewResult,
  ProjectJobDocumentGroup,
  SignedDocumentUrlResult,
  UpdateDocumentLinksInput,
  UpdateDocumentLinksResult,
} from './types';
import { documentDateRange, isDocumentDateInRange } from './retention';
import { documentWriteFailure, revalidateDocuments } from './write-support';
import { readJobDocuments } from './job-read';

// Types the in-app viewer actually previews. Everything else is delivered as a
// download so uploader-controlled active content (HTML, SVG) can never render
// inline from the storage origin.
const SAFE_INLINE_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'text/plain',
]);

function inlineSafeDisposition(mimeType: string | null): 'inline' | 'attachment' {
  return mimeType && SAFE_INLINE_MIME_TYPES.has(mimeType.toLowerCase()) ? 'inline' : 'attachment';
}

const ATTACHABLE_DOCUMENT_PAGE_SIZE = 50;

export async function getAttachableDocuments(
  rawInput: AttachableDocumentsInput,
): Promise<DocumentListResult & { hasMore?: boolean }> {
  const input = parseActionInput(attachableDocumentsInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const manager = requireManager(auth.context);
  if (!manager.success) return manager;

  let access: ActionResult;
  let linkColumn: Exclude<DocumentLinkColumn, 'request_id'>;
  switch (input.targetType) {
    case 'job':
      access = await ensureJobAccess(auth.context, input.targetId);
      linkColumn = 'job_id';
      break;
    case 'project':
      access = await ensureProjectManagerAccess(auth.context, input.targetId);
      linkColumn = 'project_id';
      break;
    case 'client':
      access = await ensureClientManagerAccess(auth.context, input.targetId);
      linkColumn = 'client_id';
      break;
    case 'employee':
      access = await ensureEmployeeManagerAccess(auth.context, input.targetId);
      linkColumn = 'employee_id';
      break;
    case 'equipment':
      access = await ensureEquipmentManagerAccess(auth.context, input.targetId);
      linkColumn = 'equipment_id';
      break;
    case 'service_case':
      access = await ensureServiceCaseManagerAccess(auth.context, input.targetId);
      linkColumn = 'service_case_id';
      break;
    case 'maintenance_coverage':
      access = await ensureMaintenanceCoverageManagerAccess(auth.context, input.targetId);
      linkColumn = 'maintenance_coverage_id';
      break;
    default:
      return { success: false, error: 'invalid_target' };
  }
  if (!access.success) return access;
  let query = auth.context.admin
    .from('ordinary_documents')
    .select('*, existing:document_links()')
    .eq('organization_id', auth.context.orgId)
    .is('deleted_at', null)
    .eq('existing.organization_id', auth.context.orgId)
    .eq(`existing.${linkColumn}`, input.targetId)
    .is('existing', null);

  query = applyDocumentSearch(query, input.searchQuery);

  if (input.category && input.category !== 'all') {
    query = query.eq('category', input.category);
  }

  const { data, error } = await query
    .order('created_at', { ascending: false })
    .limit(ATTACHABLE_DOCUMENT_PAGE_SIZE + 1);

  if (error) {
    logError('Failed to load attachable documents', error);
    return { success: false, error: 'documents_failed' };
  }

  // One row beyond the page tells the dialog that a search can find more.
  const rows = documentRowsFromOrdinaryView(data ?? []);
  const documents = await hydrateDocumentsOrNull(
    auth.context,
    rows.slice(0, ATTACHABLE_DOCUMENT_PAGE_SIZE),
    'Failed to hydrate attachable documents',
  );
  if (!documents) return { success: false, error: 'documents_failed' };
  return { success: true, documents, hasMore: rows.length > ATTACHABLE_DOCUMENT_PAGE_SIZE };
}

export async function getJobDocuments(rawJobId: string): Promise<DocumentListResult> {
  const jobId = parseActionInput(uuidSchema, rawJobId);
  if (!jobId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  return readJobDocuments(auth.context, jobId);
}

// Attachments of one request (Anfrage); manager-only like the request surface.
export async function getRequestDocuments(rawRequestId: string): Promise<DocumentListResult> {
  const requestId = parseActionInput(uuidSchema, rawRequestId);
  if (!requestId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const access = await ensureRequestManagerAccess(auth.context, requestId);
  if (!access.success) return access;

  return readLinkedDocuments(auth.context, 'request_id', requestId);
}

// An assigned employee reads the project's own documents; each job group below keeps its own job check.
async function getProjectDocuments(projectId: string): Promise<DocumentListResult> {
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const access = await ensureProjectWorkAccess(auth.context, projectId);
  if (!access.success) return access;

  return readLinkedDocuments(auth.context, 'project_id', projectId);
}

const JOB_DOCUMENT_READ_CONCURRENCY = 8;

export async function getProjectDocumentsOverview(
  rawProjectId: string,
  rawJobs: Array<Pick<Job, 'id' | 'jobNumber' | 'title'>>,
): Promise<ProjectDocumentsOverviewResult> {
  const projectId = parseActionInput(uuidSchema, rawProjectId);
  if (!projectId) return INVALID_INPUT;
  const jobs = parseActionInput(projectOverviewJobsSchema, rawJobs);
  if (!jobs) return INVALID_INPUT;
  const projectResult = await getProjectDocuments(projectId);
  if (!projectResult.success) return projectResult;

  // Bounded fan-out: each job read checks its own access and runs several queries.
  const jobDocumentGroups: ProjectJobDocumentGroup[] = [];
  for (let start = 0; start < jobs.length; start += JOB_DOCUMENT_READ_CONCURRENCY) {
    const chunk = jobs.slice(start, start + JOB_DOCUMENT_READ_CONCURRENCY);
    const reads = await Promise.all(
      chunk.map(async (job) => ({ job, result: await getJobDocuments(job.id) })),
    );
    for (const { job, result } of reads) {
      if (!result.success) {
        // A job that is gone or not the caller's is left out. Any other failure would pass for a job
        // without documents, so the overview reports it.
        if (result.error === 'job_not_found' || result.error === 'not_authorized') continue;
        return result;
      }
      if (result.documents.length === 0) continue;
      jobDocumentGroups.push({
        jobId: job.id,
        jobNumber: job.jobNumber,
        jobTitle: job.title,
        documents: result.documents,
      });
    }
  }

  return {
    success: true,
    projectDocuments: projectResult.documents,
    jobDocumentGroups,
  };
}

/** The staff choices of the link dialog. Its other choices are searched in bounded pages. */
export async function getDocumentLinkEmployees(): Promise<ActionResult<{ employees: DocumentEmployee[] }>> {
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const manager = requireManager(auth.context);
  if (!manager.success) return manager;

  const membersRead = await getOrgMembersForUser(auth.context.orgId, auth.context.userId);
  if (!membersRead.success) return membersRead;
  return {
    success: true,
    employees: membersRead.members.map((member) => ({
      userId: member.user_id,
      name: [member.first_name, member.last_name].filter(Boolean).join(' '),
      email: member.email,
    })),
  };
}

export async function getClientDocuments(rawClientId: string): Promise<DocumentListResult> {
  const clientId = parseActionInput(uuidSchema, rawClientId);
  if (!clientId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const access = await ensureClientManagerAccess(auth.context, clientId);
  if (!access.success) return access;

  return readLinkedDocuments(auth.context, 'client_id', clientId);
}

export async function getEquipmentDocuments(rawEquipmentId: string): Promise<DocumentListResult> {
  const equipmentId = parseActionInput(uuidSchema, rawEquipmentId);
  if (!equipmentId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const access = await ensureEquipmentManagerAccess(auth.context, equipmentId);
  if (!access.success) return access;

  return readLinkedDocuments(auth.context, 'equipment_id', equipmentId);
}

export async function getServiceCaseDocuments(rawServiceCaseId: string): Promise<DocumentListResult> {
  const serviceCaseId = parseActionInput(uuidSchema, rawServiceCaseId);
  if (!serviceCaseId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;
  const access = await ensureServiceCaseManagerAccess(auth.context, serviceCaseId);
  if (!access.success) return access;

  return readLinkedDocuments(auth.context, 'service_case_id', serviceCaseId);
}

export async function getMaintenanceCoverageDocuments(
  rawMaintenanceCoverageId: string,
): Promise<DocumentListResult> {
  const maintenanceCoverageId = parseActionInput(uuidSchema, rawMaintenanceCoverageId);
  if (!maintenanceCoverageId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;
  const access = await ensureMaintenanceCoverageManagerAccess(auth.context, maintenanceCoverageId);
  if (!access.success) return access;

  return readLinkedDocuments(auth.context, 'maintenance_coverage_id', maintenanceCoverageId);
}

export async function getEmployeeDocuments(rawEmployeeId: string): Promise<DocumentListResult> {
  const employeeId = parseActionInput(uuidSchema, rawEmployeeId);
  if (!employeeId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const access = await ensureEmployeeManagerAccess(auth.context, employeeId);
  if (!access.success) return access;

  return readLinkedDocuments(auth.context, 'employee_id', employeeId);
}

export async function unlinkDocument(rawInput: UnlinkDocumentInput): Promise<DocumentMutationResult> {
  const input = parseActionInput(unlinkDocumentInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const manager = requireManager(auth.context);
  if (!manager.success) return manager;

  const { data: link, error: linkError } = await loggedRead(
    'unlinkDocument: document_links read failed',
    auth.context.admin
      .from('document_links')
      .select('*')
      .eq('id', input.linkId)
      .eq('organization_id', auth.context.orgId)
      .maybeSingle(),
  );
  if (linkError) return { success: false, error: 'load_failed' };
  if (!link) return { success: false, error: 'link_not_found' };

  const document = await getManageableDocument(auth.context, link.document_id);
  if (!document.success) return document;

  const result = await writeDocumentLinks(auth.context, link.document_id, {
    removeLinkIds: [input.linkId],
    additions: [],
    fallback: 'unlink_failed',
  });
  return result.success ? { success: true } : result;
}

export async function updateDocumentLinks(
  rawInput: UpdateDocumentLinksInput,
): Promise<UpdateDocumentLinksResult> {
  const input = parseActionInput(updateDocumentLinksInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const document = await getManageableDocument(auth.context, input.documentId);
  if (!document.success) return document;

  const additions: DocumentLinkTarget[] = [
    ...(input.addJobIds ?? []).map((jobId) => ({ kind: 'job' as const, jobId })),
    ...(input.addProjectIds ?? []).map((projectId) => ({ kind: 'project' as const, projectId })),
    ...(input.addClientIds ?? []).map((clientId) => ({ kind: 'client' as const, clientId })),
    ...(input.addEmployeeIds ?? []).map((employeeId) => ({ kind: 'employee' as const, employeeId })),
    ...(input.addServiceCaseIds ?? []).map((serviceCaseId) => ({
      kind: 'service_case' as const,
      serviceCaseId,
    })),
    ...(input.addMaintenanceCoverageIds ?? []).map((maintenanceCoverageId) => ({
      kind: 'maintenance_coverage' as const,
      maintenanceCoverageId,
    })),
    ...(input.addEquipmentIds ?? []).map((equipmentId) => ({ kind: 'equipment' as const, equipmentId })),
  ];
  // All or nothing: one refused target or link leaves every link as it was.
  return writeDocumentLinks(auth.context, input.documentId, {
    removeLinkIds: input.removeLinkIds ?? [],
    additions,
    fallback: 'update_failed',
  });
}

export async function linkDocumentsToTarget(
  rawInput: LinkDocumentsToTargetInput,
): Promise<LinkDocumentsToTargetResult> {
  const input = parseActionInput(linkDocumentsToTargetInputSchema, rawInput);
  if (!input) return { ...INVALID_INPUT, linkedCount: 0, failedCount: 0 };
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) {
    return {
      success: false,
      error: auth.error,
      linkedCount: 0,
      failedCount: 0,
    };
  }

  const target = singleLinkTarget(input);
  if (!target) {
    return {
      success: false,
      error: 'invalid_target',
      linkedCount: 0,
      failedCount: input.documentIds.length,
    };
  }

  let linkedCount = 0;
  let failedCount = 0;

  for (const documentId of input.documentIds) {
    const result = await linkDocumentToTarget(auth.context, documentId, target);
    if (result.success) linkedCount++;
    else failedCount++;
  }

  if (failedCount > 0) {
    return {
      success: false,
      error: linkedCount > 0 ? 'partial_update' : 'link_failed',
      linkedCount,
      failedCount,
    };
  }

  return { success: true, linkedCount };
}

export async function getDocumentSignedUrl(rawDocumentId: string): Promise<SignedDocumentUrlResult> {
  const documentId = parseActionInput(uuidSchema, rawDocumentId);
  if (!documentId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getAuthorizedDocument(auth.context, documentId);
  if (!existing.success) return existing;

  try {
    const signedUrl = await createSignedDownloadUrl({
      path: existing.document.storage_path,
      organizationId: auth.context.orgId,
      disposition: 'attachment',
      downloadFileName: existing.document.display_name,
    });
    return { success: true, signedUrl };
  } catch (error) {
    logError('Failed to create document signed URL', error);
    return { success: false, error: 'signed_url_failed' };
  }
}

export async function getDocumentViewSignedUrl(rawDocumentId: string): Promise<SignedDocumentUrlResult> {
  const documentId = parseActionInput(uuidSchema, rawDocumentId);
  if (!documentId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getAuthorizedDocument(auth.context, documentId);
  if (!existing.success) return existing;

  try {
    const signedUrl = await createSignedDownloadUrl({
      path: existing.document.storage_path,
      organizationId: auth.context.orgId,
      disposition: inlineSafeDisposition(existing.document.mime_type),
      downloadFileName:
        inlineSafeDisposition(existing.document.mime_type) === 'attachment'
          ? existing.document.display_name
          : undefined,
    });
    return { success: true, signedUrl };
  } catch (error) {
    logError('Failed to create document view signed URL', error);
    return { success: false, error: 'signed_url_failed' };
  }
}

export async function getDocumentVersionSignedUrl(
  rawVersionId: string,
  rawOptions: { download?: boolean } = {},
): Promise<SignedDocumentUrlResult> {
  const versionId = parseActionInput(uuidSchema, rawVersionId);
  if (!versionId) return INVALID_INPUT;
  const options = parseActionInput(signedUrlOptionsSchema, rawOptions);
  if (!options) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const { data: versionRow, error: versionError } = await loggedRead(
    'getDocumentVersionSignedUrl: document_versions read failed',
    auth.context.admin
      .from('document_versions')
      .select('*')
      .eq('id', versionId)
      .eq('organization_id', auth.context.orgId)
      .maybeSingle(),
  );
  if (versionError) return { success: false, error: 'load_failed' };
  if (!versionRow) return { success: false, error: 'version_not_found' };

  const existing = await getDocumentWithHistory(auth.context, versionRow.document_id, {
    protectedVersionNumber: versionRow.version_number,
  });
  if (!existing.success) return existing;
  if (
    existing.protectedAccess?.releasedVersionNumbers &&
    !existing.protectedAccess.releasedVersionNumbers.includes(versionRow.version_number)
  ) {
    return { success: false, error: 'not_authorized' };
  }

  try {
    const disposition = options.download ? 'attachment' : inlineSafeDisposition(versionRow.mime_type);
    const signedUrl = await createSignedDownloadUrl({
      path: versionRow.storage_path,
      organizationId: auth.context.orgId,
      disposition,
      downloadFileName: disposition === 'attachment' ? versionRow.original_file_name : undefined,
    });
    return { success: true, signedUrl };
  } catch (signedUrlError) {
    logError('Failed to create version signed URL', signedUrlError);
    return { success: false, error: 'signed_url_failed' };
  }
}

export async function getDocumentDetails(rawDocumentId: string): Promise<DocumentDetailsResult> {
  const documentId = parseActionInput(uuidSchema, rawDocumentId);
  if (!documentId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getDocumentWithHistory(auth.context, documentId);
  if (!existing.success) return existing;

  const releasedVersionNumbers = existing.protectedAccess?.releasedVersionNumbers ?? null;

  const baseVersionsQuery = auth.context.admin
    .from('document_versions')
    .select('*')
    .eq('document_id', existing.document.id)
    .eq('organization_id', auth.context.orgId);
  const scopedVersionsQuery = releasedVersionNumbers
    ? baseVersionsQuery.in('version_number', releasedVersionNumbers)
    : baseVersionsQuery;
  const versionsPromise =
    releasedVersionNumbers?.length === 0
      ? Promise.resolve({ data: [], error: null })
      : scopedVersionsQuery.order('version_number', { ascending: false });
  const [versionsResult, auditResult] = await Promise.all([
    versionsPromise,
    existing.protectedAccess && !existing.protectedAccess.managedByCaller
      ? Promise.resolve({ data: [], error: null })
      : auth.context.admin
          .from('document_audit_events')
          .select('*')
          .eq('document_id', existing.document.id)
          .eq('organization_id', auth.context.orgId)
          .order('created_at', { ascending: false })
          .limit(50),
  ]);

  // One row hydrates to one document, so only a failed read leaves none.
  const [document] =
    (await hydrateDocumentsOrNull(
      auth.context,
      [existing.document],
      'getDocumentDetails: hydration failed',
    )) ?? [];
  if (!document) return { success: false, error: 'documents_failed' };

  if (versionsResult.error) {
    logError('Failed to load document versions', versionsResult.error);
    return { success: false, error: 'versions_failed', document };
  }

  if (auditResult.error) {
    logError('Failed to load document audit events', auditResult.error);
    return { success: false, error: 'audit_failed', document };
  }

  const [versions, auditEvents] = await Promise.all([
    hydrateDocumentVersions(auth.context, versionsResult.data),
    hydrateDocumentAuditEvents(auth.context, auditResult.data),
  ]);
  if (!versions) return { success: false, error: 'versions_failed', document };
  if (!auditEvents) return { success: false, error: 'audit_failed', document };
  return { success: true, document, versions, auditEvents };
}

export async function permanentlyDeleteDocument(rawDocumentId: string): Promise<DocumentMutationResult> {
  const documentId = parseActionInput(uuidSchema, rawDocumentId);
  if (!documentId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getDeletedDocumentForManager(auth.context, documentId);
  if (!existing.success) return existing;
  const early = refuseEarlyDeletion(existing.document);
  if (!early.success) return early;

  // One transaction removes the row with its version rows, links and audit
  // event, and queues every object for the scheduled purge: the bytes outlive
  // the backup window, so a restored row still finds its file. A refusal (a
  // protected personnel document, a released handover or another `on delete
  // restrict` reference) queues nothing.
  const { error } = await auth.context.admin.rpc('permanently_delete_document', {
    p_actor_id: auth.context.userId,
    p_organization_id: auth.context.orgId,
    p_document_id: existing.document.id,
  });
  if (error) {
    return documentWriteFailure(
      'Failed to permanently delete document metadata',
      error,
      ['document_not_found', 'document_has_equipment_history', 'document_filed', 'retention_period_running'],
      'delete_failed',
    );
  }

  revalidateDocuments();
  return { success: true };
}

/**
 * Sets the document date and the retention class of an ordinary document
 * until it is filed; the function records the change.
 */
export async function updateDocumentRetention(
  rawInput: UpdateDocumentRetentionInput,
): Promise<DocumentResult> {
  const input = parseActionInput(updateDocumentRetentionInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  if (!isDocumentDateInRange(input.documentDate, documentDateRange())) {
    return { success: false, error: 'document_date_out_of_range' };
  }
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getManageableDocument(auth.context, input.documentId);
  if (!existing.success) return existing;
  const filed = refuseFiledDocument(existing.document);
  if (!filed.success) return filed;

  const { data, error } = await auth.context.admin.rpc(
    'update_document_retention',
    rpcArgs('update_document_retention', {
      p_actor_id: auth.context.userId,
      p_organization_id: auth.context.orgId,
      p_document_id: existing.document.id,
      p_document_date: input.documentDate,
      p_retention_class: input.retentionClass,
    }),
  );
  if (error || !data) {
    return documentWriteFailure(
      'Failed to update document retention',
      error,
      ['document_not_found', 'protected_document_boundary', 'document_filed', 'document_date_out_of_range'],
      'update_failed',
    );
  }

  revalidateDocuments();
  return hydrateWrittenDocument(auth.context, data);
}

/**
 * Sets where a legacy original came from: its source system and old number,
 * until the document is filed; the function records the change.
 */
export async function updateDocumentOrigin(rawInput: UpdateDocumentOriginInput): Promise<DocumentResult> {
  const input = parseActionInput(updateDocumentOriginInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getManageableDocument(auth.context, input.documentId);
  if (!existing.success) return existing;
  const filed = refuseFiledDocument(existing.document);
  if (!filed.success) return filed;

  const { data, error } = await auth.context.admin.rpc(
    'update_document_origin',
    rpcArgs('update_document_origin', {
      p_actor_id: auth.context.userId,
      p_organization_id: auth.context.orgId,
      p_document_id: existing.document.id,
      p_source_system: input.sourceSystem,
      p_source_reference: input.sourceReference,
    }),
  );
  if (error || !data) {
    return documentWriteFailure(
      'Failed to update document origin',
      error,
      ['document_not_found', 'protected_document_boundary', 'document_filed'],
      'update_failed',
    );
  }

  revalidateDocuments();
  return hydrateWrittenDocument(auth.context, data);
}

/** Files (`Festschreiben`) an ordinary document: final, audited. */
export async function fileDocument(rawDocumentId: string): Promise<DocumentResult> {
  const documentId = parseActionInput(uuidSchema, rawDocumentId);
  if (!documentId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getManageableDocument(auth.context, documentId);
  if (!existing.success) return existing;
  const filed = refuseFiledDocument(existing.document);
  if (!filed.success) return filed;

  const result = await fileDocumentOriginal(auth.context.admin, {
    actorId: auth.context.userId,
    organizationId: auth.context.orgId,
    documentId: existing.document.id,
  });
  if (!result.success) return result;

  revalidateDocuments();
  return hydrateWrittenDocument(auth.context, result.document);
}
