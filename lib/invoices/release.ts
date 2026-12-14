import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { canAdminister } from '@/lib/org/can-administer';

// „Rechnungen brauchen Freigabe“: while an organization has it on, Büro
// submits a draft and only an Admin issues it („Freigeben“) or returns it
// (supabase/migrations/20270902090000_require_an_admin_release_for_invoices.sql).
// The database checks role and setting under the series' lock; these are the
// inputs and the state the pages read.

export const submitInvoiceSchema = z.object({
  invoiceId: uuidSchema,
  expectedVersion: z.number().int().min(1),
  /** One key per opening of the submit dialog: a retried press answers with the first submit. */
  attemptKey: uuidSchema,
});
export type SubmitInvoiceInput = z.input<typeof submitInvoiceSchema>;

/** The longest note an Admin gives a returned invoice. */
export const INVOICE_RETURN_NOTE_MAX_LENGTH = 500;

export const returnInvoiceSchema = submitInvoiceSchema.extend({
  note: z.string().trim().max(INVOICE_RETURN_NOTE_MAX_LENGTH),
});
export type ReturnInvoiceInput = z.input<typeof returnInvoiceSchema>;

export const setInvoiceReleaseSchema = z.object({
  /** The organization the settings page shows: a change after a switch to another one is refused. */
  organizationId: uuidSchema,
  releaseRequired: z.boolean(),
});
export type SetInvoiceReleaseInput = z.input<typeof setInvoiceReleaseSchema>;

/** The setting, how many invoices wait, and one invoice's submission or last return. */
export const invoiceReleaseSchema = z.object({
  required: z.boolean(),
  waitingCount: z.number().int().nonnegative(),
  /** While the invoice waits for release: since when, and who submitted it. */
  submission: z.object({ at: z.string(), byName: z.string().nullable() }).nullable(),
  /** While a returned invoice is a draft again: the Admin's note, or that the setting was turned off. */
  returned: z
    .object({
      at: z.string(),
      byName: z.string().nullable(),
      note: z.string().nullable(),
      releaseOff: z.boolean(),
    })
    .nullable(),
});
export type InvoiceRelease = z.output<typeof invoiceReleaseSchema>;

/**
 * What a draft's page offers its caller under the setting: „Ausstellen“ while
 * the caller issues; „Zur Freigabe vorlegen“ for Büro while the setting is
 * on; „Freigeben“ for the Admin once the draft waits; nothing for Büro while
 * it waits. A waiting draft is read-only for both.
 */
export type DraftAction = 'issue' | 'submit' | 'release' | 'waiting';

export function draftActionOf(
  role: 'admin' | 'buero',
  release: Pick<InvoiceRelease, 'required' | 'submission'>,
): DraftAction {
  if (release.submission) return canAdminister(role) ? 'release' : 'waiting';
  return issuesInvoices(role, release.required) ? 'issue' : 'submit';
}

/** Whether the caller issues and cancels invoices: an Admin always, Büro while the setting is off. */
export function issuesInvoices(role: 'admin' | 'buero', required: boolean): boolean {
  return role === 'admin' || !required;
}
