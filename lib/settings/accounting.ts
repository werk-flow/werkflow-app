import { INVOICE_TAX_RATES } from '@/lib/invoices/types';
import { z } from '@/lib/zod';
import { parseWholeNumberInput } from '@/lib/ui/decimal';
import { isValidIsoDate } from '@/lib/calendar/date-range';
import type { Database } from '@werkflow/database-types';

const purposes = { revenue: 'Rechnungen', deposit: 'Anzahlungsrechnungen', progress: 'Abschlagsrechnungen' };
export const invoiceCases = Object.entries(purposes).flatMap(([purpose, label]) =>
  INVOICE_TAX_RATES.map((rate) => ({
    label: `${label} mit ${rate / 100} % USt.`,
    purpose,
    tax_category: rate === 0 ? 'Z' : 'S',
    tax_rate_basis_points: rate,
  })),
);

const invoiceCase = z.object({
  purpose: z.string(),
  tax_category: z.string().nullable(),
  tax_rate_basis_points: z.number().nullable(),
});
type InvoiceCase = z.infer<typeof invoiceCase>;
const accountSchema = invoiceCase.extend({
  account_number: z.string().min(1),
  tax_key: z.string().nullable(),
});
type Account = z.infer<typeof accountSchema>;
type OtherDays = Pick<
  Database['public']['Tables']['accounting_mapping_versions']['Row'],
  'customer_payments_from' | 'supplier_payments_from' | 'supplier_invoices_from'
>;
export function indexOfCase(row: InvoiceCase): number {
  return invoiceCases.findIndex(
    (c) =>
      c.purpose === row.purpose &&
      c.tax_category === row.tax_category &&
      c.tax_rate_basis_points === row.tax_rate_basis_points,
  );
}

export const accountingDraft = z.object({
  adviser: z.string(),
  client: z.string(),
  chart: z.string(),
  reversal: z.string(),
  length: z.string(),
  month: z.string(),
  from: z.string(),
  accounts: z.array(z.object({ number: z.string(), key: z.string() })).length(invoiceCases.length),
});
export type AccountingDraft = z.infer<typeof accountingDraft>;
export type AccountingForm = {
  draft: AccountingDraft;
  version: number;
  open: number[];
  savedAt: string | null;
  author: string | null;
};

const answer = z.object({
  version: z.number().int().nonnegative(),
  saved_at: z.iso.datetime({ offset: true }).nullable(),
  saved_by_name: z.string().nullable(),
  settings: z
    .object({
      adviser_number: z.number(),
      client_number: z.number(),
      chart: z.enum(['SKR03', 'SKR04']),
      reversal_style: z.enum(['general_reversal', 'reversed_booking']),
      account_length: z.number(),
      fiscal_year_start_month: z.number(),
      customer_invoices_from: z.iso.date().nullable(),
    })
    .nullable(),
  accounts: z.array(accountSchema),
  invoice_cases: z.array(invoiceCase),
});
export function accountingForm(data: unknown): AccountingForm {
  const { version, settings, saved_at, saved_by_name, accounts, invoice_cases } = answer.parse(data);
  if (
    (version === 0) !== (settings === null) ||
    (version === 0) !== (saved_at === null) ||
    (!version && accounts.length)
  )
    throw new Error('incomplete_mapping');
  const used = new Set([...accounts, ...invoice_cases].map(indexOfCase));
  return {
    version,
    savedAt: saved_at,
    author: saved_by_name,
    open: invoiceCases.flatMap((_, i) => (used.has(i) ? [i] : [])),
    draft: {
      adviser: settings?.adviser_number.toString() ?? '',
      client: settings?.client_number.toString() ?? '',
      chart: settings?.chart ?? '',
      reversal: settings?.reversal_style ?? '',
      length: settings?.account_length.toString() ?? '',
      month: settings?.fiscal_year_start_month.toString() ?? '',
      from: settings?.customer_invoices_from ?? '',
      accounts: invoiceCases.map((_, i) => {
        const account = accounts.find((a) => indexOfCase(a) === i);
        return { number: account?.account_number ?? '', key: account?.tax_key ?? '' };
      }),
    },
  };
}

export function accountingFieldErrors(draft: AccountingDraft, folded: number[] = []): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!parseWholeNumberInput(draft.adviser, 1001, 9999999))
    errors.adviser = 'Gib eine Zahl von 1001 bis 9999999 an.';
  if (!parseWholeNumberInput(draft.client, 1, 99999)) errors.client = 'Gib eine Zahl von 1 bis 99999 an.';
  if (!['SKR03', 'SKR04'].includes(draft.chart)) errors.chart = 'Wähle den Kontenrahmen.';
  if (!['general_reversal', 'reversed_booking'].includes(draft.reversal))
    errors.reversal = 'Wähle aus, wie du Stornorechnungen buchst.';
  const length = parseWholeNumberInput(draft.length, 4, 8);
  if (!length) errors.length = 'Gib 4 bis 8 Ziffern an.';
  if (!parseWholeNumberInput(draft.month, 1, 12)) errors.month = 'Wähle einen Monat.';
  if (!isValidIsoDate(draft.from)) errors.from = 'Gib ein gültiges Datum an.';
  // Error order is focus order: the always-visible accounts come before the disclosure.
  const rows = [...draft.accounts.entries()];
  rows.sort(([a], [b]) => Number(folded.includes(a)) - Number(folded.includes(b)));
  for (const [i, { number, key }] of rows) {
    if (key && !number) errors[`number-${i}`] = 'Gib zum Steuerschlüssel ein Konto an.';
    else if (number && (!/^\d+$/.test(number) || !/[1-9]/.test(number) || number.length > (length ?? 8)))
      errors[`number-${i}`] = `Gib 1 bis ${length ?? 8} Ziffern an, davon mindestens eine größer als 0.`;
    if (key && !/^\d{1,4}$/.test(key)) errors[`key-${i}`] = 'Gib 1 bis 4 Ziffern an.';
  }
  return errors;
}

export function accountingWrite(
  draft: AccountingDraft,
  days: OtherDays,
  previous: Account[],
): { settings: OtherDays & Record<string, string | number | null>; accounts: Account[] } {
  const accounts = previous.filter((row) => indexOfCase(row) < 0).map((row) => accountSchema.parse(row));
  invoiceCases.forEach(({ purpose, tax_category, tax_rate_basis_points }, i) => {
    const entry = draft.accounts[i];
    if (entry?.number)
      accounts.push({
        purpose,
        tax_category,
        tax_rate_basis_points,
        account_number: entry.number,
        tax_key: entry.key || null,
      });
  });
  return {
    accounts,
    settings: {
      ...days,
      adviser_number: Number(draft.adviser),
      client_number: Number(draft.client),
      chart: draft.chart,
      reversal_style: draft.reversal,
      account_length: Number(draft.length),
      fiscal_year_start_month: Number(draft.month),
      customer_invoices_from: draft.from,
    },
  };
}
