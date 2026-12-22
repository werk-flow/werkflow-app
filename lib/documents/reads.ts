import 'server-only';

import { loggedRead, logReadErrors } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { readCompleteRows, readInBatches, LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import type { AuthorizedDocumentContext } from './access';
import { fieldWorkDocumentFilter } from './field-access';
import { documentRowsFromOrdinaryView, hydrateDocuments, type OrdinaryDocumentViewRow } from './hydration';
import { newestDocumentsFirst } from './ordering';
import { toDocumentFolder, type DocumentFolder, type DocumentListResult } from './types';

// Server reads of the document actions. They take the context of a caller
// whose access to the target the action has already checked.

export type DocumentLinkColumn =
  | 'job_id'
  | 'project_id'
  | 'client_id'
  | 'employee_id'
  | 'request_id'
  | 'equipment_id'
  | 'service_case_id'
  | 'maintenance_coverage_id';

/** The ordinary documents linked to one target, newest first. */
export async function readLinkedDocuments(
  context: AuthorizedDocumentContext,
  column: DocumentLinkColumn,
  targetId: string,
): Promise<DocumentListResult> {
  const { data: links, error: linksError } = await readCompleteRows(
    (from, to) =>
      context.admin
        .from('document_links')
        .select('document_id')
        .eq('organization_id', context.orgId)
        .eq(column, targetId)
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (linksError) {
    logReadErrors(`readLinkedDocuments: ${column} links read failed`, linksError);
    return { success: false, error: 'documents_failed' };
  }

  const documentIds = (links ?? []).map((link) => link.document_id);
  if (documentIds.length === 0) return { success: true, documents: [] };

  const { data: documents, error: documentsError } = await readInBatches(documentIds, (ids) => {
    const query = context.admin
      .from('ordinary_documents')
      .select('*, inventory_goods_receipt_originals()')
      .eq('organization_id', context.orgId)
      .in('id', [...ids])
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .order('id');
    // Field sync requires an assignment for every role and clears isManagerOrAbove for that check.
    return canDoOfficeWork(context.role) ? query : query.or(fieldWorkDocumentFilter(context.userId));
  });
  if (documentsError) {
    logReadErrors(`readLinkedDocuments: ${column} documents read failed`, documentsError);
    return { success: false, error: 'documents_failed' };
  }

  try {
    return {
      success: true,
      documents: await hydrateDocuments(
        context,
        newestDocumentsFirst(documentRowsFromOrdinaryView(documents ?? [])),
      ),
    };
  } catch (error) {
    logError(`readLinkedDocuments: ${column} hydration failed`, error);
    return { success: false, error: 'documents_failed' };
  }
}

/**
 * The `ordinary_documents` rows of the given ids in the order of the ids; an
 * id without a row is skipped. `null` when the read failed (logged).
 */
export async function readOrdinaryDocumentsInOrder(
  context: AuthorizedDocumentContext,
  documentIds: readonly string[],
  failureLabel: string,
): Promise<OrdinaryDocumentViewRow[] | null> {
  const documentsResult = await readInBatches(documentIds, (ids) =>
    context.admin
      .from('ordinary_documents')
      .select('*')
      .eq('organization_id', context.orgId)
      .in('id', [...ids]),
  );
  if (documentsResult.error) {
    logReadErrors(failureLabel, documentsResult.error);
    return null;
  }
  return documentIds.flatMap((id) => {
    const row = documentsResult.data.find((row) => row.id === id);
    return row ? [row] : [];
  });
}

/**
 * The current storage path of one document of the caller's organization:
 * `null` when no row exists, `undefined` when the read failed (logged).
 */
export async function readDocumentStoragePath(
  context: AuthorizedDocumentContext,
  documentId: string,
): Promise<string | null | undefined> {
  const { data, error } = await loggedRead(
    'readDocumentStoragePath: documents read failed',
    context.admin
      .from('documents')
      .select('storage_path')
      .eq('id', documentId)
      .eq('organization_id', context.orgId)
      .maybeSingle(),
  );
  if (error) return undefined;
  return data?.storage_path ?? null;
}

export async function getFolderBreadcrumbs({
  admin,
  orgId,
  folderId,
}: {
  admin: AuthorizedDocumentContext['admin'];
  orgId: string;
  folderId?: string | null;
}): Promise<DocumentFolder[]> {
  const breadcrumbs: DocumentFolder[] = [];
  const visited = new Set<string>();
  let currentId = folderId ?? null;
  while (currentId) {
    if (visited.has(currentId) || visited.size >= 100)
      throw new Error('Der Ordnerpfad konnte nicht geladen werden.');
    visited.add(currentId);
    const result = await admin
      .from('document_folders')
      .select('*')
      .eq('organization_id', orgId)
      .eq('id', currentId)
      .is('deleted_at', null)
      .maybeSingle();
    if (result.error || !result.data) throw new Error('Der Ordnerpfad konnte nicht geladen werden.');
    breadcrumbs.unshift(toDocumentFolder(result.data));
    currentId = result.data.parent_folder_id;
  }
  return breadcrumbs;
}

/**
 * Matches the name anywhere and the old number of a legacy original
 * (`source_reference`) exactly or by prefix, ignoring case, as
 * `list_document_page` does for the library. The prefix is an anchored
 * regular expression with every other character escaped: PostgREST reads `*`
 * in an `ilike` pattern as a wildcard.
 */
export function applyDocumentSearch<
  T extends {
    ilike: (column: string, pattern: string) => T;
    or: (filters: string) => T;
  },
>(query: T, searchQuery?: string | null): T {
  const search = searchQuery?.trim();
  if (!search) return query;

  const escapedSearch = search.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[%_]/g, '\\$&');
  const pattern = `"%${escapedSearch}%"`;
  const prefix = quoteFilterValue(`^${search.replace(/[^\p{L}\p{N}]/gu, '\\$&')}`);

  return query.or(
    `display_name.ilike.${pattern},original_file_name.ilike.${pattern},source_reference.imatch.${prefix}`,
  );
}

/** A PostgREST filter value in double quotes, its backslashes and quotes escaped. */
function quoteFilterValue(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}
