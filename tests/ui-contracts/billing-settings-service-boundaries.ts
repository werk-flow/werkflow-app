// Isolated stand-in for the billing page's actions and its read of the payment service: each action waits in
// the write gate until the spec answers it, and the next payment is what the spec last set.
import type { ActionResult } from '@/lib/action-result';
import type { readWerkflowBillingOutlook as readOutlook } from '@/lib/werkflow-billing/billing-page';
import { holdWrite } from './held-write-boundary';

type Outlook = Awaited<ReturnType<typeof readOutlook>>;
declare global {
  interface Window {
    billingOutlook?: Outlook;
  }
}

async function held<Data extends object>(
  kind: string,
  input: unknown,
  data: Data,
): Promise<ActionResult<Data>> {
  const refusal = await holdWrite(kind, input);
  return refusal ? { success: false, error: refusal } : { success: true, ...data };
}

export const cancelWerkflowSubscription = (organizationId: unknown) =>
  held('cancel', organizationId, { shown: true });
export const resumeWerkflowSubscription = (organizationId: unknown) =>
  held('resume', organizationId, { shown: false });
export const openWerkflowInvoice = (_organizationId: unknown, invoiceId: unknown) =>
  held('open-invoice', invoiceId, { url: '#rechnung' });

export async function readWerkflowBillingOutlook(): Promise<Outlook> {
  return window.billingOutlook ?? { success: false, error: 'stripe_unavailable' };
}
