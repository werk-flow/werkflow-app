import 'server-only';

import { getAuthorizedDocument, getAuthorizedDocumentContext } from '@/lib/documents/access';
import { supplierNamePattern } from '@/lib/jobs/option-types';
import { logError } from '@/lib/logging';
import { readStorageObject } from '@/lib/storage/r2';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';
import { NotReadable, type SupplierInvoiceValues } from './model';
import { readInvoiceXml } from './read-invoice';
import { invoiceRecordSchema, type InvoiceRecord } from './record-schema';

export type IncomingSnapshot = {
  record: InvoiceRecord;
  supplierMatch?: { id: string; name: string };
  original: SupplierInvoiceValues | 'failed' | null;
};

async function readInvoiceOriginal(
  actorId: string,
  orgId: string,
  record: InvoiceRecord,
): Promise<IncomingSnapshot['original']> {
  // The upload MIME can mislabel standalone XML. Only skip files the reader found unstructured.
  if (record.reading?.rule_check === 'no_data') return null;
  try {
    const auth = await getAuthorizedDocumentContext();
    if (
      !auth.success ||
      auth.context.orgId !== orgId ||
      auth.context.userId !== actorId ||
      !auth.context.isManagerOrAbove
    )
      return 'failed';
    const file = await getAuthorizedDocument(auth.context, record.document.id);
    if (!file.success) return 'failed';
    const bytes = await readStorageObject({ organizationId: orgId, path: file.document.storage_path });
    return readInvoiceXml(bytes).values;
  } catch (error) {
    if (error instanceof NotReadable) return null;
    logError('incoming original read failed', error);
    return 'failed';
  }
}

async function matchingSupplier(orgId: string, values: InvoiceRecord['values']) {
  const name = values?.seller_name?.trim();
  if (!name || values?.supplier_id || name.length > 300) return null;
  try {
    const query = createSupabaseAdminClient()
      .from('inventory_suppliers')
      .select('id,name')
      .eq('organization_id', orgId);
    // PostgREST treats a star as a wildcard too. Match special characters literally.
    const match = /[\\%_*]/.test(name)
      ? query.filter('name', 'imatch', '^' + supplierNamePattern(name) + '$')
      : query.ilike('name', name);
    const { data, error } = await match.maybeSingle();
    if (error) throw error;
    return data;
  } catch (error) {
    logError('incoming supplier match failed', error);
    return null;
  }
}

export async function readInvoiceForReview(
  actorId: string,
  orgId: string,
  invoiceId: string,
): Promise<InvoiceRecord | 'missing'> {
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
  return parsed.data;
}

export async function readIncomingRecord(
  actorId: string,
  orgId: string,
  invoiceId: string,
): Promise<IncomingSnapshot | 'missing'> {
  const record = await readInvoiceForReview(actorId, orgId, invoiceId);
  if (record === 'missing') return record;
  const [original, supplierMatch] = await Promise.all([
    readInvoiceOriginal(actorId, orgId, record),
    matchingSupplier(orgId, record.values),
  ]);
  return { record, original, ...(supplierMatch && { supplierMatch }) };
}
