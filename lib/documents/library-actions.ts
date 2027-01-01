'use server';

import { randomUUID } from 'crypto';
import { loggedRead, logReadErrors } from '@/lib/data/read-request-cache';
import { entityIdPageSchema } from '@/lib/jobs/list-page';
import { logError } from '@/lib/logging';
import { copyStorageObject, discardStorageObjects } from '@/lib/storage/r2';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { isConfirmedWriteRefusal } from '@/lib/supabase/write-refusal';
import { LIST_PAGE_SIZE, parseListPage } from '@/lib/ui/list-pagination';
import { uuidSchema } from '@/lib/validation/uuid';
import {
  ensureFolder,
  getAuthorizedDocumentContext,
  getDeletedDocumentForManager,
  getManageableDocument,
  refuseFiledDocument,
  requireManager,
} from './access';
import {
  copyDocumentInputSchema,
  documentLibraryInputSchema,
  INVALID_INPUT,
  moveDocumentInputSchema,
  parseActionInput,
  renameDocumentInputSchema,
  updateDocumentCategoryInputSchema,
  type CopyDocumentInput,
  type DocumentLibraryInput,
  type MoveDocumentInput,
  type RenameDocumentInput,
  type UpdateDocumentCategoryInput,
} from './action-schemas';
import { hydrateDocuments, hydrateFolders, hydrateWrittenDocument } from './hydration';
import { getCopyDisplayName } from './names';
import { getFolderBreadcrumbs, readOrdinaryDocumentsInOrder } from './reads';
import { buildDocumentStoragePath } from './storage-path';
import type { DocumentLibraryResult, DocumentMutationResult, DocumentResult } from './types';
import { documentWriteFailure, revalidateDocuments } from './write-support';

export async function getDocumentLibrary(
  rawInput: DocumentLibraryInput = {},
): Promise<DocumentLibraryResult> {
  const input = parseActionInput(documentLibraryInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;
  const { context } = auth;
  const manager = requireManager(context);
  if (!manager.success) return manager;
  const folderId = input.folderId ?? null;
  const view = input.view ?? 'folders';
  const sort = input.sort ?? 'name';
  const page = parseListPage(input.page);
  const folderPage = parseListPage(input.folderPage);
  if (view !== 'trash') {
    const folderCheck = await ensureFolder(context.admin, context.orgId, folderId);
    if (!folderCheck.success) return folderCheck;
  }
  const isFolderView = view === 'folders' || Boolean(folderId);
  let foldersQuery = context.admin
    .from('document_folders')
    .select('*', { count: 'exact' })
    .eq('organization_id', context.orgId)
    .is('deleted_at', null)
    .order('name')
    .order('id');
  foldersQuery = folderId
    ? foldersQuery.eq('parent_folder_id', folderId)
    : foldersQuery.is('parent_folder_id', null);
  const [selection, foldersResult] = await Promise.all([
    context.admin.rpc('list_document_page', {
      p_organization_id: context.orgId,
      p_filters: {
        folderId,
        view,
        sort,
        searchQuery: (input.searchQuery ?? '').trim().slice(0, 250),
        category: input.category ?? 'all',
        linkFilter: input.linkFilter ?? 'all',
        page,
        pageSize: input.pageSize ?? LIST_PAGE_SIZE,
      },
    }),
    isFolderView && view !== 'trash'
      ? foldersQuery.range((folderPage - 1) * LIST_PAGE_SIZE, folderPage * LIST_PAGE_SIZE - 1)
      : Promise.resolve({ data: [], error: null, count: 0 }),
  ]);
  const selected = entityIdPageSchema.safeParse(selection.data);
  logReadErrors('getDocumentLibrary: page read failed', selection.error, foldersResult.error);
  if (!selection.error && !selected.success) logError('getDocumentLibrary: unexpected page');
  if (selection.error || !selected.success || foldersResult.error)
    return { success: false, error: 'documents_failed' };
  const rows = await readOrdinaryDocumentsInOrder(
    context,
    selected.data.ids,
    'getDocumentLibrary: read failed',
  );
  if (!rows) return { success: false, error: 'documents_failed' };
  try {
    const [breadcrumbs, folders, documents] = await Promise.all([
      view === 'trash' ? [] : getFolderBreadcrumbs({ admin: context.admin, orgId: context.orgId, folderId }),
      hydrateFolders(context, foldersResult.data),
      hydrateDocuments(context, rows),
    ]);
    return {
      success: true,
      page,
      total: selected.data.total,
      folderPage,
      folderTotal: foldersResult.count ?? 0,
      breadcrumbs,
      folders,
      documents,
    };
  } catch (error) {
    logError('Error hydrating the document library', error);
    return { success: false, error: 'documents_failed' };
  }
}

export async function renameDocument(rawInput: RenameDocumentInput): Promise<DocumentResult> {
  const input = parseActionInput(renameDocumentInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getManageableDocument(auth.context, input.documentId);
  if (!existing.success) return existing;

  const displayName = input.displayName.trim();
  if (!displayName) {
    return { success: false, error: 'name_required' };
  }

  const { data, error } = await auth.context.admin.rpc('rename_document', {
    p_actor_id: auth.context.userId,
    p_organization_id: auth.context.orgId,
    p_document_id: existing.document.id,
    p_display_name: displayName,
  });
  if (error || !data) {
    return documentWriteFailure('Failed to rename document', error, ['document_not_found'], 'update_failed');
  }

  revalidateDocuments();
  return hydrateWrittenDocument(auth.context, data);
}

export async function updateDocumentCategory(rawInput: UpdateDocumentCategoryInput): Promise<DocumentResult> {
  const input = parseActionInput(updateDocumentCategoryInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getManageableDocument(auth.context, input.documentId);
  if (!existing.success) return existing;

  const { data, error } = await auth.context.admin.rpc('update_document_category', {
    p_actor_id: auth.context.userId,
    p_organization_id: auth.context.orgId,
    p_document_id: existing.document.id,
    p_category: input.category,
  });
  if (error || !data) {
    return documentWriteFailure(
      'Failed to update document category',
      error,
      ['document_not_found'],
      'update_failed',
    );
  }

  revalidateDocuments();
  return hydrateWrittenDocument(auth.context, data);
}

export async function moveDocument(rawInput: MoveDocumentInput): Promise<DocumentResult> {
  const input = parseActionInput(moveDocumentInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getManageableDocument(auth.context, input.documentId);
  if (!existing.success) return existing;

  // Keep sending p_display_name for compatibility. The database uses the locked name
  // and numbers it only if the target already has it.
  const { data, error } = await auth.context.admin.rpc(
    'move_document',
    rpcArgs('move_document', {
      p_actor_id: auth.context.userId,
      p_organization_id: auth.context.orgId,
      p_document_id: existing.document.id,
      p_folder_id: input.folderId || null,
      p_display_name: existing.document.display_name,
    }),
  );
  if (error || !data) {
    return documentWriteFailure(
      'Failed to move document',
      error,
      [
        'document_not_found',
        'protected_document_boundary',
        'invalid_target',
        'folder_not_found',
        'not_authorized',
      ],
      'update_failed',
    );
  }

  revalidateDocuments();
  return hydrateWrittenDocument(auth.context, data);
}

export async function copyDocument(rawInput: CopyDocumentInput): Promise<DocumentResult> {
  const input = parseActionInput(copyDocumentInputSchema, rawInput);
  if (!input) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getManageableDocument(auth.context, input.documentId);
  if (!existing.success) return existing;

  const { data: protectedDocument, error: protectedDocumentError } = await loggedRead(
    'copyDocument: personnel_documents read failed',
    auth.context.admin
      .from('personnel_documents')
      .select('id')
      .eq('organization_id', auth.context.orgId)
      .eq('document_id', existing.document.id)
      .maybeSingle(),
  );
  if (protectedDocumentError) return { success: false, error: 'load_failed' };
  if (protectedDocument) {
    return { success: false, error: 'protected_document_boundary' };
  }

  const folderCheck = await ensureFolder(auth.context.admin, auth.context.orgId, input.targetFolderId);
  if (!folderCheck.success) return folderCheck;

  const documentId = randomUUID();
  const storagePath = buildDocumentStoragePath({
    organizationId: auth.context.orgId,
    documentId,
    fileName: existing.document.original_file_name,
  });

  try {
    await copyStorageObject({
      organizationId: auth.context.orgId,
      sourcePath: existing.document.storage_path,
      targetPath: storagePath,
      contentType: existing.document.mime_type,
    });
  } catch (storageCopyError) {
    logError('Failed to copy document storage object', storageCopyError);
    return { success: false, error: 'copy_failed' };
  }

  // The object exists first; only a refused registration discards it. A source that has another
  // file by now is a refusal.
  const { data, error } = await auth.context.admin.rpc(
    'copy_document_file',
    rpcArgs('copy_document_file', {
      p_actor_id: auth.context.userId,
      p_organization_id: auth.context.orgId,
      p_source_document_id: existing.document.id,
      p_source_storage_path: existing.document.storage_path,
      p_document_id: documentId,
      p_folder_id: input.targetFolderId || null,
      p_storage_path: storagePath,
      p_display_name: getCopyDisplayName(existing.document.display_name),
    }),
  );
  if (error || !data) {
    const failure = documentWriteFailure(
      'Failed to create copied document metadata',
      error,
      ['document_not_found', 'protected_document_boundary', 'folder_not_found', 'version_conflict'],
      'copy_failed',
    );
    if (isConfirmedWriteRefusal(error)) {
      await discardStorageObjects({ organizationId: auth.context.orgId, paths: [storagePath] });
      return failure;
    }
    // Only the answer may be lost: a saved copy is the result, and without proof its object stays.
    const saved = await getManageableDocument(auth.context, documentId);
    if (!saved.success) return failure;
    revalidateDocuments();
    return hydrateWrittenDocument(auth.context, saved.document);
  }

  revalidateDocuments();
  return hydrateWrittenDocument(auth.context, data);
}

export async function deleteDocument(rawDocumentId: string): Promise<DocumentMutationResult> {
  const documentId = parseActionInput(uuidSchema, rawDocumentId);
  if (!documentId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getManageableDocument(auth.context, documentId);
  if (!existing.success) return existing;
  const filed = refuseFiledDocument(existing.document);
  if (!filed.success) return filed;

  const { error } = await auth.context.admin.rpc('trash_document', {
    p_actor_id: auth.context.userId,
    p_organization_id: auth.context.orgId,
    p_document_id: existing.document.id,
  });
  if (error) {
    return documentWriteFailure(
      'Failed to delete document metadata',
      error,
      ['document_not_found', 'document_filed'],
      'delete_failed',
    );
  }

  revalidateDocuments();
  return { success: true };
}

export async function restoreDocument(rawDocumentId: string): Promise<DocumentMutationResult> {
  const documentId = parseActionInput(uuidSchema, rawDocumentId);
  if (!documentId) return INVALID_INPUT;
  const auth = await getAuthorizedDocumentContext();
  if (!auth.success) return auth;

  const existing = await getDeletedDocumentForManager(auth.context, documentId);
  if (!existing.success) return existing;

  // Keep sending p_display_name for compatibility. The function restores into the document's folder,
  // or without one when it is gone, and numbers the locked name only if it is taken there.
  const { error } = await auth.context.admin.rpc('restore_document', {
    p_actor_id: auth.context.userId,
    p_organization_id: auth.context.orgId,
    p_document_id: existing.document.id,
    p_display_name: existing.document.display_name,
  });
  if (error) {
    return documentWriteFailure(
      'Failed to restore document',
      error,
      ['document_not_found', 'not_authorized'],
      'restore_failed',
    );
  }

  revalidateDocuments();
  return { success: true };
}
