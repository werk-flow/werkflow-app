import 'server-only';

import { createHash } from 'node:crypto';

import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { getManageableDocument, type AuthorizedDocumentContext } from '@/lib/documents/access';
import { documentUploadPath } from '@/lib/documents/upload-core';
import {
  acceptUploadedObject,
  discardStagedUpload,
  getAvailableDisplayName,
  isRefusedFile,
  revalidateDocuments,
} from '@/lib/documents/write-support';
import { logError } from '@/lib/logging';
import { discardStorageObjects, readStorageObject, uploadStagingPath } from '@/lib/storage/r2';
import { toJson } from '@/lib/supabase/json';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { isConfirmedWriteRefusal, writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

import type { InvoiceFinding, RuleCheck } from './model';
import { readOriginal } from './read-original';

/**
 * What register_supplier_invoice refuses for a reason the caller can act on. `invalid_input` is
 * missing: the reader keeps to the database's bounds, so it would be a fault of the server.
 */
const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'document_not_found',
    'document_changed',
    'document_linked',
    'document_filed',
    'document_is_supplier_invoice',
    'protected_document_boundary',
    'already_finalized',
    'read_committed_required',
  ]),
);

type ReceivedInvoice = {
  supplierInvoiceId: string;
  /** Whether the invoice was registered with values; without them the office types them in. */
  hasValues: boolean;
  ruleCheck: RuleCheck;
  findings: InvoiceFinding[];
};

/** An invoice of the organization with the same file, or of the same supplier with the same number. */
const knownInvoiceSchema = z
  .object({
    id: z.string(),
    state: z.string(),
    registered_at: z.string(),
    supplier_name: z.string().nullable(),
    invoice_number: z.string().nullable(),
    gross_cents: z.number().nullable(),
  })
  .transform((known) => ({
    id: known.id,
    state: known.state,
    registeredAt: known.registered_at,
    supplierName: known.supplier_name,
    invoiceNumber: known.invoice_number,
    grossCents: known.gross_cents,
  }));
const knownInvoicesSchema = z.array(knownInvoiceSchema);
/** The ids a refused duplicate carries in its detail. */
const knownIdsSchema = z.array(uuidSchema);

type DuplicateRefusal = ActionFailure<'supplier_invoice_duplicate'> & {
  knownInvoices: z.output<typeof knownInvoicesSchema>;
};
type ReceiveResult = ActionResult<{ received: ReceivedInvoice }> | DuplicateRefusal;

type ReceiveRequest = {
  documentId: string;
  attemptKey: string;
  /** The name of an uploaded file whose ticket this document id came from and that no finalize registered. */
  fileName?: string | undefined;
  /** The person takes the invoice although these are known, for this reason. */
  duplicateOf?: { invoiceIds: string[]; reason: string } | undefined;
};

/** The file of an upload: the ticket's key, and what storage says about the copy only this attempt wrote. */
type UploadedFile = {
  uploadPath: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
};

/**
 * Registers a supplier invoice with the values its structured data states: a
 * document of the library, or with `fileName` an upload that becomes one in
 * the same database call. A finding never stops it. The findings are stored
 * with the registration. The same request again, under the same attempt key,
 * answers the first invoice as it was registered, also when the reader takes
 * other values from the file since. Its findings are those of a new read of
 * the original; the stored ones stay the first.
 *
 * A refused duplicate names the known invoices. Its upload becomes no
 * document, and its staged file waits for the purge, so the same request with
 * `duplicateOf` needs no second upload. A document that was in the library
 * before stays there.
 */
export async function receiveSupplierInvoice(
  context: AuthorizedDocumentContext,
  request: ReceiveRequest,
): Promise<ReceiveResult> {
  const fileName = request.fileName === undefined ? undefined : request.fileName.trim() || 'Dokument';
  const registerStored = async (storagePath: string) => {
    const result = await register(context, request, storagePath, null);
    // The try that registered this upload may have lost its answer, and then left the staged file.
    if (result.success && fileName !== undefined) {
      await discardStagedUpload(context.orgId, documentUploadPath(context, request.documentId, fileName));
    }
    return result;
  };
  const stored = await getManageableDocument(context, request.documentId);
  if (stored.success) return registerStored(stored.document.storage_path);
  if (fileName === undefined || stored.error !== 'document_not_found') return stored;

  const received = await receiveUpload(context, request, fileName);
  if (received.success || !['file_missing', 'already_finalized'].includes(received.error)) return received;
  // An earlier try of this upload may have registered it since the read above.
  const since = await getManageableDocument(context, request.documentId);
  if (since.success) return registerStored(since.document.storage_path);
  return since.error === 'load_failed' ? since : received;
}

async function receiveUpload(
  context: AuthorizedDocumentContext,
  request: ReceiveRequest,
  fileName: string,
): Promise<ReceiveResult> {
  const uploadPath = documentUploadPath(context, request.documentId, fileName);
  const copy = await acceptUploadedObject({
    organizationId: context.orgId,
    storagePath: uploadPath,
    failureLabel: 'receiveSupplierInvoice: uploaded file check failed',
  });
  if (!copy.success) {
    if (isRefusedFile(copy.error)) await discardStagedUpload(context.orgId, uploadPath);
    return copy;
  }
  const { storagePath, sizeBytes, contentType } = copy;
  return register(context, request, storagePath, { uploadPath, fileName, sizeBytes, contentType });
}

async function register(
  context: AuthorizedDocumentContext,
  { documentId, attemptKey, duplicateOf }: ReceiveRequest,
  storagePath: string,
  upload: UploadedFile | null,
): Promise<ReceiveResult> {
  const discardCopy = async () => {
    if (upload) await discardStorageObjects({ organizationId: context.orgId, paths: [storagePath] });
  };
  const discardStaged = async () => {
    if (upload) await discardStagedUpload(context.orgId, upload.uploadPath);
  };

  let bytes: Uint8Array;
  try {
    bytes = await readStorageObject({ organizationId: context.orgId, path: storagePath });
  } catch (error) {
    logError('receiveSupplierInvoice: original read failed', error);
    await discardCopy();
    return { success: false, error: 'load_failed' };
  }

  const { values, ruleCheck, findings } = await readOriginal(bytes);
  const { data: supplierInvoiceId, error } = await context.admin.rpc(
    'register_supplier_invoice',
    rpcArgs('register_supplier_invoice', {
      p_actor_id: context.userId,
      p_organization_id: context.orgId,
      p_attempt_key: attemptKey,
      p_document_id: documentId,
      p_storage_path: storagePath,
      p_content_hash: createHash('sha256').update(bytes).digest('hex'),
      p_value_source: values && 'structured',
      p_values: values,
      p_duplicate_of_ids: duplicateOf?.invoiceIds ?? [],
      p_duplicate_reason: duplicateOf?.reason ?? null,
      p_reading: toJson({ rule_check: ruleCheck, findings }),
      p_upload: upload && {
        original_file_name: upload.fileName,
        display_name: await getAvailableDisplayName({
          admin: context.admin,
          orgId: context.orgId,
          preferredName: upload.fileName,
        }),
        mime_type: upload.contentType,
        size_bytes: upload.sizeBytes,
      },
    }),
  );
  if (error?.message === 'supplier_invoice_duplicate') {
    await discardCopy();
    if (upload) await queueStaged(context, upload.uploadPath);
    return duplicateRefusal(context, error.details);
  }
  if (error) {
    // After an unknown outcome both objects stay: the registration may still commit.
    if (isConfirmedWriteRefusal(error)) {
      await discardCopy();
      // Another upload took the free name meanwhile: a retry of this one gets the next.
      if (error.message !== 'create_failed') await discardStaged();
    }
    return refusal(error, 'save_failed', 'receiveSupplierInvoice: registration failed');
  }
  await discardStaged();

  // The registration filed the document.
  revalidateDocuments();
  const first = await context.admin
    .from('supplier_invoice_revisions')
    .select('id')
    .eq('organization_id', context.orgId)
    .eq('supplier_invoice_id', supplierInvoiceId)
    .eq('version', 1)
    .maybeSingle();
  if (first.error) {
    logError('receiveSupplierInvoice: registered values read failed', first.error);
    return { success: false, error: 'load_failed' };
  }
  return {
    success: true,
    received: { supplierInvoiceId, hasValues: first.data !== null, ruleCheck, findings },
  };
}

/** Leaves the staged file of a refused duplicate to the purge, whose delay is the person's time to take it anyway. */
async function queueStaged(context: AuthorizedDocumentContext, uploadPath: string): Promise<void> {
  const { error } = await context.admin.rpc('queue_storage_purge', {
    p_organization_id: context.orgId,
    p_paths: [uploadStagingPath(context.orgId, uploadPath)],
  });
  // As after any failed cleanup, the object is left over; the person's answer stays the same.
  if (error) logError('receiveSupplierInvoice: staged file not queued', error);
}

async function duplicateRefusal(context: AuthorizedDocumentContext, detail: string): Promise<ReceiveResult> {
  const { data, error } = await context.admin.rpc('get_known_supplier_invoices', {
    p_actor_id: context.userId,
    p_organization_id: context.orgId,
    p_supplier_invoice_ids: knownIdsSchema.parse(JSON.parse(detail)),
  });
  if (error) return refusal(error, 'load_failed', 'receiveSupplierInvoice: known invoices read failed');
  return {
    success: false,
    error: 'supplier_invoice_duplicate',
    knownInvoices: knownInvoicesSchema.parse(data),
  };
}
