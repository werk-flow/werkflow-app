import 'server-only';

import { getAuthorizedDocument, getAuthorizedDocumentContext } from '@/lib/documents/access';
import { inlineSafeDisposition } from '@/lib/documents/types';
import { logError } from '@/lib/logging';
import { readStorageObject } from '@/lib/storage/r2';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';
import { NotReadable, type SupplierInvoiceValues } from './model';
import { readInvoiceXml } from './read-invoice';
import { invoiceRecordSchema, type InvoiceRecord } from './record-schema';

export type IncomingSnapshot = {
  record: InvoiceRecord;
  original: SupplierInvoiceValues | 'failed' | null;
};

async function readInvoiceOriginal(
  actorId: string,
  orgId: string,
  document: InvoiceRecord['document'],
): Promise<IncomingSnapshot['original']> {
  // A file without a reliable type can still be an XRechnung. Let the bounded reader identify it.
  const mime = document.mime_type?.toLowerCase() ?? null;
  if (inlineSafeDisposition(mime) === 'inline' && mime !== 'text/plain') return null;
  try {
    const auth = await getAuthorizedDocumentContext();
    if (
      !auth.success ||
      auth.context.orgId !== orgId ||
      auth.context.userId !== actorId ||
      !auth.context.isManagerOrAbove
    )
      return 'failed';
    const file = await getAuthorizedDocument(auth.context, document.id);
    if (!file.success) return 'failed';
    const bytes = await readStorageObject({ organizationId: orgId, path: file.document.storage_path });
    return readInvoiceXml(bytes).values;
  } catch (error) {
    if (error instanceof NotReadable) return null;
    logError('incoming original read failed', error);
    return 'failed';
  }
}

export async function readIncomingRecord(
  actorId: string,
  orgId: string,
  invoiceId: string,
): Promise<IncomingSnapshot | 'missing'> {
  const id = uuidSchema.safeParse(invoiceId.toLowerCase());
  if (!id.success) return 'missing';
  const { data, error } = await createSupabaseAdminClient().rpc('get_supplier_invoice', {
    p_actor_id: actorId,
    p_organization_id: orgId,
    p_supplier_invoice_id: id.data,
  });
  if (error?.code === 'P0001' && ['supplier_invoice_not_found', 'not_authorized'].includes(error.message))
    return 'missing';
  const parsed = invoiceRecordSchema.safeParse(data);
  if (error || !parsed.success || parsed.data.id !== id.data) throw new Error('incoming_record_failed');
  const record = parsed.data;
  return { record, original: await readInvoiceOriginal(actorId, orgId, record.document) };
}
