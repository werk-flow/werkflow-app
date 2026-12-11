import 'server-only';

import type { AuthorizedDocumentContext } from './access';
import type { DocumentRow } from './types';
import { isJsonRecord } from '@/lib/supabase/json';
import { readInBatches, readCompleteRows, LIST_ROW_CAP } from '@/lib/supabase/query-batches';

/** Originals carry these facts through both library copy paths, even after a source is deleted. */
export async function readDocumentsClosedToNewLinks(
  context: AuthorizedDocumentContext,
  rows: DocumentRow[],
): Promise<Set<string>> {
  const closed = new Set<string>();
  const invoiceCandidates: string[] = [];
  for (const row of rows) {
    if (!isJsonRecord(row.metadata)) continue;
    if (
      (typeof row.metadata.offerId === 'string' && typeof row.metadata.revision === 'number') ||
      typeof row.metadata.offerAcceptanceId === 'string'
    )
      closed.add(row.id);
    if (typeof row.metadata.invoiceId === 'string') invoiceCandidates.push(row.id);
  }
  // Invoice copies keep the metadata too, but only the registered original refuses new links.
  const invoices = await readInBatches(invoiceCandidates, (ids) =>
    readCompleteRows(
      (from, to) =>
        context.admin
          .from('invoices')
          .select('original_document_id')
          .eq('organization_id', context.orgId)
          .in('original_document_id', [...ids])
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (invoices.error) throw new Error('Dokumentverknüpfungen konnten nicht vollständig geladen werden.');
  for (const invoice of invoices.data)
    if (invoice.original_document_id) closed.add(invoice.original_document_id);
  return closed;
}
