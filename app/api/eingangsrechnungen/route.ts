import { getAuthorizedDocumentContext, requireManager } from '@/lib/documents/access';
import { MAX_DUPLICATE_INVOICES } from '@/lib/incoming-invoices/model';
import { receiveSupplierInvoice } from '@/lib/incoming-invoices/receive';
import { logError } from '@/lib/logging';
import { verifySameOriginJsonRequest } from '@/lib/security/same-origin';
import { boundedText } from '@/lib/validation/text';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const privateHeaders = { 'Cache-Control': 'private, no-store' };

const bodySchema = z.strictObject({
  documentId: uuidSchema,
  attemptKey: uuidSchema,
  /** For an upload that is no document yet, the file name its ticket was asked with. */
  fileName: boundedText(1000).optional(),
  /** Takes a duplicate anyway: the known invoices the person saw, and why. */
  duplicateOf: z
    .strictObject({
      invoiceIds: z.array(uuidSchema).min(1).max(MAX_DUPLICATE_INVOICES),
      reason: boundedText(1000).trim().min(1),
    })
    .optional(),
});

const STATUS: Readonly<Record<string, number>> = {
  invalid_input: 400,
  file_empty: 400,
  not_authenticated: 401,
  document_not_found: 404,
  file_missing: 404,
  document_changed: 409,
  document_linked: 409,
  document_filed: 409,
  document_is_supplier_invoice: 409,
  protected_document_boundary: 409,
  supplier_invoice_duplicate: 409,
  attempt_changed: 409,
  already_finalized: 409,
  file_too_large: 413,
  read_committed_required: 503,
  load_failed: 503,
  save_failed: 503,
  upload_failed: 503,
  unavailable: 503,
};

/** Any other failure is a refused caller: no active organization, no membership or no office role. */
function refuse(error: string, details: object = {}): Response {
  return Response.json({ error, ...details }, { status: STATUS[error] ?? 403, headers: privateHeaders });
}

/**
 * Receives a supplier invoice from an upload, or from a document the library
 * stored. A route handler, not a Server Action: it is reachable before its
 * screen exists (werk-flow/werkflow-planning#1064). The body names the file,
 * the retry key and a person's decision about a duplicate; every value of the
 * invoice comes from the stored original.
 */
export async function POST(request: Request): Promise<Response> {
  if (!verifySameOriginJsonRequest(request).allowed) return refuse('forbidden_origin');
  const body: unknown = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return refuse('invalid_input');

  try {
    const auth = await getAuthorizedDocumentContext();
    if (!auth.success) return refuse(auth.error);
    const manager = requireManager(auth.context);
    if (!manager.success) return refuse(manager.error);
    const result = await receiveSupplierInvoice(auth.context, parsed.data);
    if ('knownInvoices' in result) return refuse(result.error, { knownInvoices: result.knownInvoices });
    if (!result.success) return refuse(result.error);
    return Response.json(result.received, { headers: privateHeaders });
  } catch (error) {
    logError('receiveSupplierInvoiceRoute: receiving failed', error);
    return refuse('unavailable');
  }
}
