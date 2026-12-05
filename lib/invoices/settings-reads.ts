import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  invoiceNumberingSchema,
  invoiceSettingsSchema,
  nextInvoiceNumberSchema,
  type InvoiceNumbering,
  type InvoiceSettings,
  type NextInvoiceNumber,
} from './settings';

const settingsReadSchema = invoiceSettingsSchema.extend({ numbering: invoiceNumberingSchema });

// The page and the issue and cancel actions authorize Admin or Büro and resolve the organization first.
// A failed read throws.

/** The organization's terms, release setting, number series and kind choices in one read. */
export async function readInvoiceSettings(
  organizationId: string,
): Promise<InvoiceSettings & { numbering: InvoiceNumbering }> {
  const selected = await createSupabaseAdminClient().rpc('get_invoice_settings', {
    p_organization_id: organizationId,
  });
  const parsed = settingsReadSchema.safeParse(selected.data);
  if (selected.error || !parsed.success) throw new Error('invoice_settings_read_failed');
  return parsed.data;
}

/**
 * The number `invoiceId`'s issue would take now: a draft's from its kind's series, an issued
 * invoice's Stornorechnung's from the invoice's own series.
 */
export async function readNextInvoiceNumber(
  organizationId: string,
  invoiceId: string,
): Promise<NextInvoiceNumber> {
  const selected = await createSupabaseAdminClient().rpc('get_invoice_next_number', {
    p_organization_id: organizationId,
    p_invoice_id: invoiceId,
  });
  const parsed = nextInvoiceNumberSchema.safeParse(selected.data);
  if (selected.error || !parsed.success) throw new Error('invoice_next_number_read_failed');
  return parsed.data;
}
