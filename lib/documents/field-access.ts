import { jsonRecordOrEmpty } from '@/lib/supabase/json';
import type { DocumentRow } from './types';

// Keep the row check and its PostgREST filter in step with app_private.can_access_document.
const financialCategories = ['invoice', 'offer', 'contract'];

export function isFieldDocument(document: Pick<DocumentRow, 'category' | 'retention_class'>): boolean {
  return !financialCategories.includes(document.category) && document.retention_class === null;
}

/** Only a work assignment also opens the worker's own uploads and filed delivery notes. */
export function isFieldWorkDocument(document: DocumentRow, userId: string): boolean {
  return (
    document.uploaded_by === userId ||
    isFieldDocument(document) ||
    (document.category === 'other' &&
      document.filed_at !== null &&
      jsonRecordOrEmpty(document.metadata).goodsReceiptId != null)
  );
}

export function fieldWorkDocumentFilter(userId: string): string {
  const ordinary = financialCategories.map((category) => `category.neq.${category}`);
  return [
    `uploaded_by.eq.${userId}`,
    `and(${ordinary.join(',')},retention_class.is.null)`,
    'and(category.eq.other,filed_at.not.is.null,metadata->>goodsReceiptId.not.is.null)',
  ].join(',');
}
