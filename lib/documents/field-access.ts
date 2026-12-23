import { isJsonRecord } from '@/lib/supabase/json';
import type { DocumentRow } from './types';

// Keep the row check and its PostgREST filter in step with app_private.can_access_document.
const financialCategories = ['invoice', 'offer', 'contract'];

export function isFieldDocument(
  document: Pick<DocumentRow, 'category' | 'retention_class'>,
  receiptOriginal = false,
): boolean {
  return (
    !financialCategories.includes(document.category) && (document.retention_class === null || receiptOriginal)
  );
}

/** Only a work assignment also opens the worker's own uploads and filed delivery notes. */
export function isFieldWorkDocument(
  document: Pick<DocumentRow, 'id' | 'uploaded_by' | 'category' | 'retention_class'>,
  userId: string | null,
  original: unknown,
): boolean {
  // PostgREST embeds one object for the unique (document_id, organization_id) pair.
  const receiptOriginal = isJsonRecord(original) && original.document_id === document.id;
  return (userId !== null && document.uploaded_by === userId) || isFieldDocument(document, receiptOriginal);
}

export function fieldWorkDocumentFilter(userId: string): string {
  const ordinary = financialCategories.map((category) => `category.neq.${category}`).join(',');
  return [
    `uploaded_by.eq.${userId}`,
    `and(${ordinary},retention_class.is.null)`,
    `and(${ordinary},inventory_goods_receipt_originals.not.is.null)`,
  ].join(',');
}
