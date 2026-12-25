import 'server-only';

import { createHash } from 'node:crypto';

import type { ActionResult } from '@/lib/action-result';
import { getManageableDocument, type AuthorizedDocumentContext } from '@/lib/documents/access';
import { revalidateDocuments } from '@/lib/documents/write-support';
import { logError } from '@/lib/logging';
import { readStorageObject } from '@/lib/storage/r2';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';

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
    'supplier_invoice_duplicate',
    'read_committed_required',
  ]),
);

export type ReceivedInvoice = {
  supplierInvoiceId: string;
  /** Whether the document gave the values; without them the office types them in. */
  hasValues: boolean;
  ruleCheck: RuleCheck;
  findings: InvoiceFinding[];
};

/**
 * Registers a stored document of the library as a supplier invoice, with the
 * values its structured data states. A finding never stops it. The findings
 * are answered, not stored: the same request again, under the same attempt
 * key, reads the original anew and answers the first invoice.
 */
export async function receiveSupplierInvoice(
  context: AuthorizedDocumentContext,
  { documentId, attemptKey }: { documentId: string; attemptKey: string },
): Promise<ActionResult<{ received: ReceivedInvoice }>> {
  const existing = await getManageableDocument(context, documentId);
  if (!existing.success) return existing;
  const storagePath = existing.document.storage_path;

  let bytes: Uint8Array;
  try {
    bytes = await readStorageObject({ organizationId: context.orgId, path: storagePath });
  } catch (error) {
    logError('receiveSupplierInvoice: original read failed', error);
    return { success: false, error: 'load_failed' };
  }

  const { values, ruleCheck, findings } = await readOriginal(bytes);
  const { data, error } = await context.admin.rpc(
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
    }),
  );
  if (error || !data) return refusal(error, 'save_failed', 'receiveSupplierInvoice: registration failed');

  // The registration filed the document.
  revalidateDocuments();
  return {
    success: true,
    received: { supplierInvoiceId: data, hasValues: values !== null, ruleCheck, findings },
  };
}
