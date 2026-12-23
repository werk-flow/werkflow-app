import 'server-only';

import { randomUUID } from 'node:crypto';

import type { PostgrestError, PostgrestSingleResponse } from '@supabase/supabase-js';

import type { ActionFailure } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { fieldWorkDocumentFilter } from '@/lib/documents/field-access';
import type { AuthContext } from '@/lib/jobs/auth';
import { logError } from '@/lib/logging';
import { discardStorageObjects } from '@/lib/storage/r2';
import type { AdminClient } from '@/lib/supabase/admin';
import type { Json } from '@werkflow/database-types';
import { isConfirmedWriteRefusal } from '@/lib/supabase/write-refusal';

import { mapArtifactError } from './errors';

/**
 * The key one export attempt stores its object under. A fresh id per attempt
 * keeps two exports of the same content apart, so an attempt that fails or
 * turns out a duplicate removes only its own object.
 */
export function workArtifactExportStoragePath(
  organizationId: string,
  revisionId: string,
  exportFile: { rendererVersion: string; contentHash: string },
): string {
  return `${organizationId}/work-artifact-exports/${revisionId}/${randomUUID()}/${exportFile.rendererVersion}-${exportFile.contentHash}.html`;
}

/** The document a committed export of this revision, renderer and content already registered. */
export async function readRenderedExport(
  admin: AdminClient,
  organizationId: string,
  revisionId: string,
  exportFile: { rendererVersion: string; contentHash: string },
): Promise<{ data: { document_id: string } | null; error: PostgrestError | null }> {
  return loggedRead(
    'exportWorkArtifact: work_artifact_revision_documents read failed',
    admin
      .from('work_artifact_revision_documents')
      .select('document_id')
      .eq('organization_id', organizationId)
      .eq('revision_id', revisionId)
      .eq('relation', 'rendered_export')
      .eq('renderer_version', exportFile.rendererVersion)
      .eq('content_hash', exportFile.contentHash)
      .maybeSingle(),
  );
}

/** The target is authorized. A replay also needs today's access to its report document. */
export async function checkExportReplay(
  admin: AdminClient,
  context: AuthContext,
  documentId: string,
): Promise<ActionFailure | null> {
  if (context.isManagerOrAbove) return null;
  const { data, error } = await loggedRead(
    'exportWorkArtifact: report access read failed',
    admin
      .from('ordinary_documents')
      .select('id, inventory_goods_receipt_originals()')
      .eq('organization_id', context.orgId)
      .eq('id', documentId)
      .is('deleted_at', null)
      .or(fieldWorkDocumentFilter(context.userId))
      .maybeSingle(),
  );
  if (error) return { success: false, error: 'load_failed' };
  return data ? null : { success: false, error: 'not_authorized' };
}

/**
 * Registers a stored export: one transaction writes the document, its link,
 * the artifact relation and action and the audit event, or refuses and
 * changes nothing.
 */
export async function registerWorkArtifactExport(
  admin: AdminClient,
  registration: {
    organizationId: string;
    actorId: string;
    artifactId: string;
    revisionId: string;
    input: { linkId: string; actionId: string; expectedVersion: number; documentId: string };
    storagePath: string;
    exportFile: { fileName: string; bytes: Buffer; rendererVersion: string; contentHash: string };
  },
): Promise<PostgrestSingleResponse<Json>> {
  const { input, exportFile } = registration;
  return admin.rpc('export_work_artifact', {
    p_organization_id: registration.organizationId,
    p_actor_id: registration.actorId,
    p_artifact_id: registration.artifactId,
    p_revision_id: registration.revisionId,
    p_link_id: input.linkId,
    p_action_id: input.actionId,
    p_expected_version: input.expectedVersion,
    p_document_id: input.documentId,
    p_storage_path: registration.storagePath,
    p_file_name: exportFile.fileName,
    p_size_bytes: exportFile.bytes.byteLength,
    p_renderer_version: exportFile.rendererVersion,
    p_content_hash: exportFile.contentHash,
  });
}

/** The failure of a refused export registration, after its unreferenced object is removed. */
export async function refuseWorkArtifactExport(
  organizationId: string,
  storagePath: string,
  error: { message?: string; code?: string } | null,
): Promise<ActionFailure> {
  // A refused registration wrote nothing, so the attempt's own object is
  // unreferenced; after an unknown outcome it stays.
  if (isConfirmedWriteRefusal(error)) await discardStorageObjects({ organizationId, paths: [storagePath] });
  logError('Failed to export work artifact', error);
  const code = mapArtifactError(error);
  return {
    success: false,
    error: code === 'work_artifact_action_failed' ? 'work_artifact_export_failed' : code,
  };
}
