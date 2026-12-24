import { getAuthorizedDocumentContext, requireManager } from '@/lib/documents/access';
import { receiveSupplierInvoice } from '@/lib/incoming-invoices/receive';
import { logError } from '@/lib/logging';
import { verifySameOriginJsonRequest } from '@/lib/security/same-origin';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const privateHeaders = { 'Cache-Control': 'private, no-store' };

const bodySchema = z.strictObject({ documentId: uuidSchema, attemptKey: uuidSchema });

const STATUS: Readonly<Record<string, number>> = {
  invalid_input: 400,
  not_authenticated: 401,
  document_not_found: 404,
  document_changed: 409,
  document_linked: 409,
  document_filed: 409,
  document_is_supplier_invoice: 409,
  protected_document_boundary: 409,
  supplier_invoice_duplicate: 409,
  attempt_changed: 409,
  read_committed_required: 503,
  load_failed: 503,
  save_failed: 503,
  unavailable: 503,
};

/** Any other failure is a refused caller: no active organization, no membership or no office role. */
function refuse(error: string): Response {
  return Response.json({ error }, { status: STATUS[error] ?? 403, headers: privateHeaders });
}

/**
 * Receives a supplier invoice from a document the library stored. A route
 * handler, not a Server Action: it is reachable before its screen exists
 * (werk-flow/werkflow-planning#1064). The body names the document and the
 * retry key only; every value comes from the stored original.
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
    if (!result.success) return refuse(result.error);
    return Response.json(result.received, { headers: privateHeaders });
  } catch (error) {
    logError('receiveSupplierInvoiceRoute: receiving failed', error);
    return refuse('unavailable');
  }
}
