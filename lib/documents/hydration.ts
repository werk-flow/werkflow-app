import 'server-only';

// Hydration of document, folder, version, and audit rows into their view
// models. These are internal server helpers, not Server Actions: they take the
// admin client, or for documents the whole context, from an authorized caller in
// the action modules and must never be exported from a 'use server' module.

import { readDocumentsClosedToNewLinks } from './link-options';
import { readProfileReferences } from '@/lib/profile-reference';
import { readableDocumentLinks, type AuthorizedDocumentContext } from './access';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import type { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@werkflow/database-types';
import { readCompleteRows, readInBatches, LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import {
  toDocumentFolder,
  toDocumentLink,
  toDocumentAuditEvent,
  toDocumentVersion,
  toDocumentArchive,
  toOrganizationDocument,
  type DocumentAuditEvent,
  type DocumentAuditEventRow,
  type DocumentFolder,
  type DocumentFolderRow,
  type DocumentLink,
  type DocumentLinkRow,
  type DocumentResult,
  type DocumentRow,
  type DocumentVersion,
  type DocumentVersionRow,
  type OrganizationDocument,
} from './types';

type SupabaseAdmin = ReturnType<typeof createSupabaseAdminClient>;

function collectDocumentLinkTargetIds(linkRows: DocumentLinkRow[]): {
  jobIds: string[];
  projectIds: string[];
  clientIds: string[];
  employeeIds: string[];
  requestIds: string[];
  equipmentIds: string[];
  serviceCaseIds: string[];
  maintenanceCoverageIds: string[];
  offerIds: string[];
} {
  const jobIds = Array.from(
    new Set(linkRows.map((link) => link.job_id).filter((id): id is string => Boolean(id))),
  );
  const projectIds = Array.from(
    new Set(linkRows.map((link) => link.project_id).filter((id): id is string => Boolean(id))),
  );
  const clientIds = Array.from(
    new Set(linkRows.map((link) => link.client_id).filter((id): id is string => Boolean(id))),
  );
  const employeeIds = Array.from(
    new Set(linkRows.map((link) => link.employee_id).filter((id): id is string => Boolean(id))),
  );
  const requestIds = Array.from(
    new Set(linkRows.map((link) => link.request_id).filter((id): id is string => Boolean(id))),
  );
  const equipmentIds = Array.from(
    new Set(linkRows.map((link) => link.equipment_id).filter((id): id is string => Boolean(id))),
  );
  const serviceCaseIds = Array.from(
    new Set(linkRows.map((link) => link.service_case_id).filter((id): id is string => Boolean(id))),
  );
  const maintenanceCoverageIds = Array.from(
    new Set(linkRows.map((link) => link.maintenance_coverage_id).filter((id): id is string => Boolean(id))),
  );
  const offerIds = Array.from(
    new Set(linkRows.map((link) => link.offer_id).filter((id): id is string => Boolean(id))),
  );
  return {
    jobIds,
    projectIds,
    clientIds,
    employeeIds,
    requestIds,
    equipmentIds,
    serviceCaseIds,
    maintenanceCoverageIds,
    offerIds,
  };
}

type DocumentLinkTargetIds = ReturnType<typeof collectDocumentLinkTargetIds>;

/** The jobs, projects, clients and employees the links name. */
function readCoreLinkTargets(
  admin: SupabaseAdmin,
  organizationIds: string[],
  { jobIds, projectIds, clientIds, employeeIds }: DocumentLinkTargetIds,
) {
  return Promise.all([
    jobIds.length > 0
      ? readInBatches(jobIds, (ids) =>
          admin
            .from('jobs')
            .select('id, title, job_number')
            .in('organization_id', organizationIds)
            .in('id', [...ids]),
        )
      : Promise.resolve({ data: [], error: null }),
    projectIds.length > 0
      ? readInBatches(projectIds, (ids) =>
          admin
            .from('projects')
            .select('id, name, project_number')
            .in('organization_id', organizationIds)
            .in('id', [...ids]),
        )
      : Promise.resolve({ data: [], error: null }),
    clientIds.length > 0
      ? readInBatches(clientIds, (ids) =>
          admin
            .from('clients')
            .select('id, name')
            .in('organization_id', organizationIds)
            .in('id', [...ids]),
        )
      : Promise.resolve({ data: [], error: null }),
    employeeIds.length > 0
      ? readInBatches(employeeIds, (ids) =>
          admin
            .from('profiles')
            .select('id, first_name, last_name, email')
            .in('id', [...ids]),
        )
      : Promise.resolve({ data: [], error: null }),
  ]);
}

/** The requests, equipment, service cases, maintenance coverages and offers the links name. */
function readServiceLinkTargets(
  admin: SupabaseAdmin,
  organizationIds: string[],
  { requestIds, equipmentIds, serviceCaseIds, maintenanceCoverageIds, offerIds }: DocumentLinkTargetIds,
) {
  return Promise.all([
    requestIds.length > 0
      ? readInBatches(requestIds, (ids) =>
          admin
            .from('client_requests')
            .select('id, request_number, summary')
            .in('organization_id', organizationIds)
            .in('id', [...ids]),
        )
      : Promise.resolve({ data: [], error: null }),
    equipmentIds.length > 0
      ? readInBatches(equipmentIds, (ids) =>
          admin
            .from('installed_equipment')
            .select('id, equipment_number, name')
            .in('organization_id', organizationIds)
            .in('id', [...ids]),
        )
      : Promise.resolve({ data: [], error: null }),
    serviceCaseIds.length > 0
      ? readInBatches(serviceCaseIds, (ids) =>
          admin
            .from('service_cases')
            .select('id, case_number, summary')
            .in('organization_id', organizationIds)
            .in('id', [...ids]),
        )
      : Promise.resolve({ data: [], error: null }),
    maintenanceCoverageIds.length > 0
      ? readInBatches(maintenanceCoverageIds, (ids) =>
          admin
            .from('maintenance_coverages')
            .select('id, coverage_number')
            .in('organization_id', organizationIds)
            .in('id', [...ids]),
        )
      : Promise.resolve({ data: [], error: null }),
    // Only a manager reads an offer link (readableDocumentLinks).
    offerIds.length > 0
      ? readInBatches(offerIds, (ids) =>
          admin
            .from('offers')
            .select('id, offer_number')
            .in('organization_id', organizationIds)
            .in('id', [...ids]),
        )
      : Promise.resolve({ data: [], error: null }),
  ]);
}

async function readDocumentLinkTargets(
  admin: SupabaseAdmin,
  organizationIds: string[],
  targetIds: DocumentLinkTargetIds,
) {
  const [
    [jobsResult, projectsResult, clientsResult, employeesResult],
    [requestsResult, equipmentResult, serviceCasesResult, maintenanceCoveragesResult, offersResult],
  ] = await Promise.all([
    readCoreLinkTargets(admin, organizationIds, targetIds),
    readServiceLinkTargets(admin, organizationIds, targetIds),
  ]);

  if (
    [
      jobsResult,
      projectsResult,
      clientsResult,
      employeesResult,
      requestsResult,
      equipmentResult,
      serviceCasesResult,
      maintenanceCoveragesResult,
      offersResult,
    ].some((result) => result.error)
  )
    throw new Error('Dokumentverknüpfungen konnten nicht geladen werden.');
  return {
    jobsResult,
    projectsResult,
    clientsResult,
    employeesResult,
    requestsResult,
    equipmentResult,
    serviceCasesResult,
    maintenanceCoveragesResult,
    offersResult,
  };
}

function rowsById<Row extends { id: string }>(rows: readonly Row[]): Map<string, Row> {
  return new Map(rows.map((row) => [row.id, row]));
}

function indexDocumentLinkTargets(results: Awaited<ReturnType<typeof readDocumentLinkTargets>>) {
  const {
    jobsResult,
    projectsResult,
    clientsResult,
    employeesResult,
    requestsResult,
    equipmentResult,
    serviceCasesResult,
    maintenanceCoveragesResult,
    offersResult,
  } = results;
  const jobsById = rowsById(jobsResult.data);
  const projectsById = rowsById(projectsResult.data);
  const clientsById = rowsById(clientsResult.data);
  const employeesById = rowsById(employeesResult.data);
  const requestsById = rowsById(requestsResult.data);
  const equipmentById = rowsById(equipmentResult.data);
  const serviceCasesById = rowsById(serviceCasesResult.data);
  const maintenanceCoveragesById = rowsById(maintenanceCoveragesResult.data);
  const offersById = rowsById(offersResult.data);
  return {
    jobsById,
    projectsById,
    clientsById,
    employeesById,
    requestsById,
    equipmentById,
    serviceCasesById,
    maintenanceCoveragesById,
    offersById,
  };
}

// A record that comes out of another one stands before it: the job before its project, the project
// before its customer. A list row has room for one or two links, so these come first.
const LINK_ORDER = [
  'job_id',
  'offer_id',
  'service_case_id',
  'request_id',
  'maintenance_coverage_id',
  'equipment_id',
  'project_id',
  'client_id',
  'employee_id',
] as const satisfies readonly (keyof DocumentLinkRow)[];

function linkRank(link: DocumentLinkRow): number {
  return LINK_ORDER.findIndex((target) => Boolean(link[target]));
}

// By code unit, a time without a fraction ("08:00:00+00:00") stands before one with it
// ("08:00:00.1+00:00"). `localeCompare` turns the two around, and a `Date` drops the microseconds.
function compareText(first: string, second: string): number {
  return first < second ? -1 : first > second ? 1 : 0;
}

/** One fixed order for the links of a document: by kind, then the older link, then the id. */
function compareDocumentLinks(first: DocumentLinkRow, second: DocumentLinkRow): number {
  return (
    linkRank(first) - linkRank(second) ||
    compareText(first.created_at, second.created_at) ||
    compareText(first.id, second.id)
  );
}

function buildDocumentLinksByDocumentId(
  linkRows: DocumentLinkRow[],
  targets: ReturnType<typeof indexDocumentLinkTargets>,
): Map<string, DocumentLink[]> {
  const {
    jobsById,
    projectsById,
    clientsById,
    employeesById,
    requestsById,
    equipmentById,
    serviceCasesById,
    maintenanceCoveragesById,
    offersById,
  } = targets;
  const linksByDocumentId = new Map<string, DocumentLink[]>();
  for (const linkRow of linkRows.toSorted(compareDocumentLinks)) {
    const job = linkRow.job_id ? jobsById.get(linkRow.job_id) : null;
    const project = linkRow.project_id ? projectsById.get(linkRow.project_id) : null;
    const client = linkRow.client_id ? clientsById.get(linkRow.client_id) : null;
    const employee = linkRow.employee_id ? employeesById.get(linkRow.employee_id) : null;
    const request = linkRow.request_id ? requestsById.get(linkRow.request_id) : null;
    const equipment = linkRow.equipment_id ? equipmentById.get(linkRow.equipment_id) : null;
    const serviceCase = linkRow.service_case_id ? serviceCasesById.get(linkRow.service_case_id) : null;
    const maintenanceCoverage = linkRow.maintenance_coverage_id
      ? maintenanceCoveragesById.get(linkRow.maintenance_coverage_id)
      : null;
    const offer = linkRow.offer_id ? offersById.get(linkRow.offer_id) : null;
    const employeeName = employee
      ? [employee.first_name, employee.last_name].filter(Boolean).join(' ') || employee.email
      : null;
    const links = linksByDocumentId.get(linkRow.document_id) ?? [];
    links.push(
      toDocumentLink(linkRow, {
        jobTitle: job?.title ?? null,
        jobNumber: job?.job_number ?? null,
        projectName: project?.name ?? null,
        projectNumber: project?.project_number ?? null,
        clientName: client?.name ?? null,
        employeeName: employeeName ?? null,
        employeeEmail: employee?.email ?? null,
        requestNumber: request?.request_number ?? null,
        requestSummary: request?.summary ?? null,
        equipmentNumber: equipment?.equipment_number ?? null,
        equipmentName: equipment?.name ?? null,
        serviceCaseNumber: serviceCase?.case_number ?? null,
        serviceCaseSummary: serviceCase?.summary ?? null,
        maintenanceCoverageNumber: maintenanceCoverage?.coverage_number ?? null,
        offerNumber: offer?.offer_number ?? null,
      }),
    );
    linksByDocumentId.set(linkRow.document_id, links);
  }
  return linksByDocumentId;
}

export type OrdinaryDocumentViewRow = Database['public']['Views']['ordinary_documents']['Row'];

/**
 * Rows of the `ordinary_documents` view as `documents` rows. The view selects
 * NOT NULL table columns, but Postgres reports every view column as nullable,
 * so a row without its required columns is dropped and logged.
 */
export function documentRowsFromOrdinaryView(rows: readonly OrdinaryDocumentViewRow[]): DocumentRow[] {
  const documents = rows.flatMap((row): DocumentRow[] => {
    const {
      id,
      organization_id,
      category,
      created_at,
      current_version_number,
      display_name,
      document_date,
      metadata,
      original_file_name,
      size_bytes,
      storage_bucket,
      storage_path,
      updated_at,
      uploaded_by,
    } = row;
    if (
      id === null ||
      organization_id === null ||
      category === null ||
      created_at === null ||
      current_version_number === null ||
      display_name === null ||
      document_date === null ||
      metadata === null ||
      original_file_name === null ||
      size_bytes === null ||
      storage_bucket === null ||
      storage_path === null ||
      updated_at === null ||
      uploaded_by === null
    ) {
      return [];
    }
    return [
      {
        id,
        organization_id,
        category,
        created_at,
        current_version_number,
        display_name,
        document_date,
        metadata,
        original_file_name,
        size_bytes,
        storage_bucket,
        storage_path,
        updated_at,
        uploaded_by,
        copied_from_document_id: row.copied_from_document_id,
        delete_reason: row.delete_reason,
        deleted_at: row.deleted_at,
        deleted_by: row.deleted_by,
        folder_id: row.folder_id,
        mime_type: row.mime_type,
        retention_class: row.retention_class,
        retention_ends_on: row.retention_ends_on,
        filed_at: row.filed_at,
        filed_by: row.filed_by,
        source_system: row.source_system,
        source_reference: row.source_reference,
      },
    ];
  });
  if (documents.length !== rows.length) {
    logError(`Dropped ${rows.length - documents.length} ordinary_documents rows without required columns`);
  }
  return documents;
}

/** The documents with the links the caller may see (`readableDocumentLinks`) resolved to their targets. */
export async function hydrateDocuments(
  context: AuthorizedDocumentContext,
  rows: DocumentRow[],
): Promise<OrganizationDocument[]> {
  if (rows.length === 0) return [];
  const { admin } = context;

  const documentIds = rows.map((row) => row.id);
  // A manager also reads who filed each document.
  const personIds = Array.from(
    new Set(
      rows.flatMap((row) =>
        context.isManagerOrAbove && row.filed_by ? [row.uploaded_by, row.filed_by] : [row.uploaded_by],
      ),
    ),
  );
  // Every related read stays inside the documents' organizations; the admin client bypasses RLS.
  const organizationIds = [...new Set(rows.map((row) => row.organization_id))];

  const [linksResult, peopleResult, closedToNewLinks] = await Promise.all([
    readInBatches(documentIds, (ids) =>
      readCompleteRows(
        (from, to) =>
          admin
            .from('document_links')
            .select('*')
            .in('document_id', [...ids])
            .in('organization_id', organizationIds)
            .order('id')
            .range(from, to),
        LIST_ROW_CAP,
      ),
    ),
    readProfileReferences(admin, context.orgId, personIds),
    context.isManagerOrAbove ? readDocumentsClosedToNewLinks(context, rows) : new Set<string>(),
  ]);

  if (linksResult.error || peopleResult.error)
    throw new Error('Dokumentverknüpfungen konnten nicht vollständig geladen werden.');
  const linkRows = await readableDocumentLinks(context, linksResult.data);
  const targetResults = await readDocumentLinkTargets(
    admin,
    organizationIds,
    collectDocumentLinkTargetIds(linkRows),
  );
  const linksByDocumentId = buildDocumentLinksByDocumentId(linkRows, indexDocumentLinkTargets(targetResults));

  return rows.map((row) =>
    toOrganizationDocument({
      row,
      uploader: peopleResult.data.get(row.uploaded_by) ?? null,
      canAddLinks: context.isManagerOrAbove && !closedToNewLinks.has(row.id),
      links: linksByDocumentId.get(row.id) ?? [],
      archive: context.isManagerOrAbove
        ? toDocumentArchive(row, row.filed_by ? (peopleResult.data.get(row.filed_by) ?? null) : null)
        : null,
    }),
  );
}

/**
 * hydrateDocuments for an action that reports a failed related read as a
 * result, never as a throw: `null` when hydration failed (logged).
 */
export async function hydrateDocumentsOrNull(
  context: AuthorizedDocumentContext,
  rows: DocumentRow[],
  failureLabel: string,
): Promise<OrganizationDocument[] | null> {
  try {
    return await hydrateDocuments(context, rows);
  } catch (error) {
    logError(failureLabel, error);
    return null;
  }
}

/**
 * The result of a committed document write. A failed hydration returns
 * `documents_failed`, so the caller never reports the write itself as failed.
 */
export async function hydrateWrittenDocument(
  context: AuthorizedDocumentContext,
  row: DocumentRow,
): Promise<DocumentResult> {
  const [document] =
    (await hydrateDocumentsOrNull(context, [row], 'Failed to hydrate a written document')) ?? [];
  if (!document) return { success: false, error: 'documents_failed' };
  return { success: true, document };
}

export async function hydrateFolders(
  { admin, orgId }: AuthorizedDocumentContext,
  rows: DocumentFolderRow[],
): Promise<DocumentFolder[]> {
  if (rows.length === 0) return [];

  const creatorIds = Array.from(new Set(rows.map((row) => row.created_by)));
  const { data: creators, error } = await readProfileReferences(admin, orgId, creatorIds);
  if (error) throw new Error('Ordnerinformationen konnten nicht vollständig geladen werden.');

  return rows.map((row) => toDocumentFolder(row, creators.get(row.created_by) ?? null));
}

/** Null when the uploader names could not be read (logged). */
export async function hydrateDocumentVersions(
  { admin, orgId }: AuthorizedDocumentContext,
  rows: DocumentVersionRow[],
): Promise<DocumentVersion[] | null> {
  if (rows.length === 0) return [];

  const uploaderIds = Array.from(new Set(rows.map((row) => row.uploaded_by)));
  const { data: uploaders, error } = await readProfileReferences(admin, orgId, uploaderIds);
  if (error) {
    logReadFailure('hydrateDocumentVersions: uploader profiles failed', error);
    return null;
  }

  return rows.map((row) =>
    toDocumentVersion({
      row,
      uploader: uploaders.get(row.uploaded_by) ?? null,
    }),
  );
}

/** Null when the actor names could not be read (logged). */
export async function hydrateDocumentAuditEvents(
  { admin, orgId }: AuthorizedDocumentContext,
  rows: DocumentAuditEventRow[],
): Promise<DocumentAuditEvent[] | null> {
  if (rows.length === 0) return [];

  const actorIds = Array.from(
    new Set(rows.map((row) => row.actor_id).filter((actorId): actorId is string => Boolean(actorId))),
  );
  const { data: actors, error } = await readProfileReferences(admin, orgId, actorIds);
  if (error) {
    logReadFailure('hydrateDocumentAuditEvents: actor profiles failed', error);
    return null;
  }

  return rows.map((row) =>
    toDocumentAuditEvent({
      row,
      actor: row.actor_id ? (actors.get(row.actor_id) ?? null) : null,
    }),
  );
}
