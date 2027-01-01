import type { ReturnInvoiceInput } from '@/lib/invoices/release';
import { holdWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

// What components/rechnungen/invoice-release.tsx reaches on the server: „Zurückgeben“ and
// „Zur Freigabe vorlegen“ wait for the spec's answer, and a refresh tells the fixture to render what is saved.

/** `answer_lost` throws, as a return whose answer never arrived. */
export async function returnInvoiceToDraft(
  input: ReturnInvoiceInput,
): Promise<{ success: true; version: number } | { success: false; error: string }> {
  const refusal = await holdWrite('returnInvoiceToDraft', input);
  if (refusal === 'answer_lost') throw new Error('The answer of the return was lost.');
  return refusal ? { success: false, error: refusal } : { success: true, version: 4 };
}

export { submitInvoiceForRelease } from './invoice-editor-service-boundaries';

export function useRouter(): { refresh: () => void } {
  return { refresh: () => void window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT)) };
}
