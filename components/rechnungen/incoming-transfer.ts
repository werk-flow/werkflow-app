import { describeFailure } from '@werkflow/copy/action-messages';
import type { DocumentUploadRow } from '@/components/dokumente/document-upload-rows';
import { stageDocumentUpload } from '@/lib/documents/upload-client';
import { incomingStates } from '@/lib/incoming-invoices/list';
import { MAX_DUPLICATE_INVOICES } from '@/lib/incoming-invoices/model';
import { logError } from '@/lib/logging';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

const duplicate = z.object({
  error: z.literal('supplier_invoice_duplicate'),
  knownInvoices: z
    .array(
      z.object({
        id: uuidSchema,
        invoiceNumber: z.string().nullable(),
        grossCents: z.number().int().nullable(),
        state: z.enum(incomingStates),
        supplierName: z.string().nullable(),
        registeredAt: z.string(),
      }),
    )
    .min(1),
});
type Known = z.output<typeof duplicate>['knownInvoices'];
type Registration = {
  documentId: string;
  fileName: string;
  attemptKey: string;
  duplicateOf?: { invoiceIds: string[]; reason: string };
};
export type InvoiceUpload = DocumentUploadRow & { request?: Registration; known?: Known };

const already = 'Die Datei ist schon gespeichert. Prüfe, ob die Rechnung im Eingang steht.';
const missing = 'Die Datei ist nicht mehr verfügbar. Lade sie erneut hoch.';
const messages = {
  file_missing: missing,
  document_not_found: missing,
  document_changed: 'Die Datei hat sich geändert. Lade das Original erneut hoch.',
  file_empty: 'Die Datei ist leer. Wähle eine andere Datei.',
  file_too_large: 'Die Datei ist größer als 50 MB. Wähle eine kleinere Datei.',
  document_is_supplier_invoice: already,
  already_finalized: already,
  attempt_changed: already,
  document_linked: 'Die Datei ist schon verknüpft. Lade das Original als eigene Datei hoch.',
  document_filed: 'Die Datei ist festgeschrieben. Lade das Original als eigene Datei hoch.',
  protected_document_boundary: 'Die Datei ist geschützt. Wähle eine andere Datei.',
  invalid_input: 'Die Angaben sind ungültig. Prüfe den Dateinamen und lade die Datei erneut hoch.',
  not_authorized: 'Du darfst hier keine Rechnung aufnehmen. Prüfe, ob du in der richtigen Organisation bist.',
};
const retry = 'Die Rechnung konnte nicht aufgenommen werden. Versuche es erneut.';

export async function transferInvoice(
  row: InvoiceUpload,
  organizationId: string,
  progress: (value: number) => void,
  signal: AbortSignal,
): Promise<InvoiceUpload> {
  const base = { file: row.file, id: row.id, transferred: null };
  let request = row.request;
  if (!request) {
    const staged = await stageDocumentUpload(row.file, organizationId, progress, signal);
    if (!staged.success) return { ...base, status: 'error', failure: staged.error };
    request = { documentId: staged.documentId, fileName: row.file.name, attemptKey: crypto.randomUUID() };
  }
  // Keep the entire request on an uncertain outcome, including a decision already made.
  try {
    const response = await fetch('/api/eingangsrechnungen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
    });
    const data: unknown = await response.json();
    if (response.ok && z.object({ supplierInvoiceId: uuidSchema }).safeParse(data).success)
      return { ...base, status: 'done' };
    const question = duplicate.safeParse(data);
    if (response.status === 409 && question.success) {
      if (question.data.knownInvoices.length > MAX_DUPLICATE_INVOICES)
        return {
          ...base,
          status: 'error',
          failureText: 'Zu viele Rechnungen stimmen überein. Prüfe die vorhandenen Rechnungen im Eingang.',
        };
      return { ...base, status: 'decision', known: question.data.knownInvoices, request };
    }
    const refusal = z.object({ error: z.string() }).safeParse(data);
    const code = refusal.data?.error ?? 'unknown';
    return {
      ...base,
      status: 'error',
      request,
      failureText: describeFailure(code, messages, retry),
      ...(!Object.hasOwn(messages, code) && { failure: 'not_saved' as const }),
    };
  } catch (error) {
    if (!signal.aborted) logError('incoming registration failed', error);
    return { ...base, status: 'error', request, failure: 'not_saved', failureText: retry };
  }
}
