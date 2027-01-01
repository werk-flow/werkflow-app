// Isolated stand-ins for what the invoice editor, the invoice settings forms
// and „Versand“ reach on the server: the catalog read, the settings and series
// saves, a manual record and a retried send wait for the spec's answer (held-write-boundary.ts); issuing,
// release, sending, realtime and links stay inert. Router pushes update the URL.
import type { DeliveryMailDefaults } from '@/lib/delivery/delivery-types';
import type { BatchReleaseInput, BatchReleaseOutcome } from '@/lib/invoices/batch-release';
import type { InvoiceLineSourceRef } from '@/lib/invoices/line-sources';
import type {
  DeleteInvoiceNumberSeriesInput,
  SaveInvoiceNumberSeriesInput,
  SaveInvoiceSettingsInput,
  SetInvoiceKindSeriesInput,
} from '@/lib/invoices/settings';
import { holdWrite, unexpectedWrite } from './held-write-boundary';
import { answerReads, unexpectedRead } from './background-read-boundaries';

export async function readInvoiceLineSource(input: InvoiceLineSourceRef) {
  const refusal = await holdWrite('readInvoiceLineSource', input);
  if (refusal) return { success: false as const, error: refusal };
  return {
    success: true as const,
    line: {
      name: 'Monteurstunde',
      description: '',
      unit: 'hour' as const,
      unitPriceCents: 7200,
      priceQuantity: 1 as const,
      taxRateBasisPoints: 1900 as const,
      source: { kind: input.kind, id: input.id, number: 'L-7', name: 'Monteurstunde', archived: false },
    },
  };
}

export async function saveInvoiceSettings(input: SaveInvoiceSettingsInput) {
  const refusal = await holdWrite('saveInvoiceSettings', input);
  return refusal ? { success: false as const, error: refusal } : { success: true as const, version: 2 };
}

export async function saveInvoiceNumberSeries(input: SaveInvoiceNumberSeriesInput) {
  const refusal = await holdWrite('saveInvoiceNumberSeries', input);
  return refusal
    ? { success: false as const, error: refusal }
    : { success: true as const, id: input.series?.id ?? '', version: 2 };
}

export async function deleteInvoiceNumberSeries(input: DeleteInvoiceNumberSeriesInput) {
  const refusal = await holdWrite('deleteInvoiceNumberSeries', input);
  return refusal ? { success: false as const, error: refusal } : { success: true as const };
}

export async function setInvoiceKindSeries(input: SetInvoiceKindSeriesInput) {
  const refusal = await holdWrite('setInvoiceKindSeries', input);
  return refusal ? { success: false as const, error: refusal } : { success: true as const };
}

/** Turning the release off returns two waiting invoices. */
export async function setInvoiceReleaseRequired(input: { organizationId: string; releaseRequired: boolean }) {
  const refusal = await holdWrite('setInvoiceReleaseRequired', input);
  return refusal
    ? { success: false as const, error: refusal }
    : { success: true as const, returned: input.releaseRequired ? 0 : 2 };
}

/**
 * A retry the spec accepts fails: the provider refuses the mail, and the
 * server's record holds an attempt without an answer, which a row that
 * predates it does not show.
 */
export async function retryInvoiceDelivery(input: { deliveryId: string; expectedAttempt: number }) {
  const refusal = await holdWrite('retryInvoiceDelivery', input);
  if (refusal) return { success: false as const, error: refusal };
  return {
    success: true as const,
    state: 'failed' as const,
    failureCode: 'email_provider_422',
    outcomeUnknown: true,
  };
}

/** The first pressed invoice issues without its original; the checks refuse the second. */
export async function releaseUnremarkableInvoices(input: BatchReleaseInput) {
  const refusal = await holdWrite('releaseUnremarkableInvoices', input);
  if (refusal) return { success: false as const, error: refusal };
  const [first, second] = input.invoices;
  const outcome: BatchReleaseOutcome = {
    released: first
      ? [{ invoiceId: first.invoiceId, invoiceNumber: 'RE-2037-007', originalFiled: false }]
      : [],
    failed: second ? [{ invoiceId: second.invoiceId, error: 'release_set_changed', findings: [] }] : [],
  };
  return { success: true as const, ...outcome };
}

export async function markInvoiceSentManually(input: { invoiceId: string; note: string }) {
  const refusal = await holdWrite('markInvoiceSentManually', input);
  return refusal ? { success: false as const, error: refusal } : { success: true as const };
}

/** `lost` is a send whose answer never arrives: the mail may have gone out. */
export async function sendInvoiceEmail(
  input: DeliveryMailDefaults & { invoiceId: string; attemptKey: string },
) {
  const refusal = await holdWrite('sendInvoiceEmail', input);
  if (refusal === 'email_provider_422')
    return { success: true as const, state: 'failed' as const, failureCode: refusal };
  if (refusal === 'lost') throw new Error('The answer was lost.');
  return refusal
    ? { success: false as const, error: refusal }
    : { success: true as const, state: 'sent' as const, failureCode: null };
}

/** Both refuse with the spec's code; no contract needs them accepted. */
export async function cancelInvoice(input: { invoiceId: string; reason: string; correct: boolean }) {
  const error = await holdWrite('cancelInvoice', input);
  if (error === 'lost') throw new Error('The answer was lost.');
  return {
    success: false as const,
    error: error ?? 'cancel_failed',
    ...(error === 'attempt_changed' && { stornoId: '96000000-0000-4000-8000-000000000102' }),
  };
}
export async function fileInvoiceOriginal(input: { invoiceId: string }) {
  return {
    success: false as const,
    error: (await holdWrite('fileInvoiceOriginal', input)) ?? 'original_failed',
  };
}

export const issueInvoice = unexpectedWrite;
export const submitInvoiceForRelease = unexpectedWrite;
export const returnInvoiceToDraft = unexpectedWrite;

export function useRouter() {
  return {
    refresh() {},
    push: (path: string) => window.history.pushState(null, '', path),
    replace() {},
    back() {},
    forward() {},
    prefetch() {},
  };
}

export function useRealtimeRouterRefresh(): void {}

export default function Link({ children, ...link }: React.ComponentProps<'a'>) {
  return <a {...link}>{children}</a>;
}

/** The proposal reads when the office opens sending; the test chooses the current channel. */
export async function getInvoiceDeliveryDefaults(invoiceId: string) {
  const refusal = await holdWrite('getInvoiceDeliveryDefaults', { invoiceId });
  if (refusal && refusal !== 'post') return { success: false as const, error: refusal };
  return {
    success: true as const,
    defaults: {
      recipient: 'rechnung@lindenhof.example',
      subject: 'Rechnung RE-2037-001',
      text: 'Guten Tag,',
      preferPost: refusal === 'post',
    },
  };
}

answerReads({
  'invoice-delivery-defaults': (input) =>
    input && typeof input === 'object' && 'invoiceId' in input
      ? getInvoiceDeliveryDefaults(String(input.invoiceId))
      : unexpectedRead('invoice-delivery-defaults', input),
});
