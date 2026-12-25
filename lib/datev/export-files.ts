import { formatBerlinLocalDateTime } from '@werkflow/domain/berlin';
import type { ActionFailure } from '@/lib/action-result';
import { z } from '@/lib/zod';
import { writeBookingBatch, type DatevBooking } from './booking-batch';
import { writePersonalAccounts, type DatevPersonalAccount } from './personal-accounts';

/** What the files need of the batch that `get_accounting_export` answers; the rest is left out. */
const exportSchema = z.object({
  number: z.number(),
  period_from: z.string(),
  period_to: z.string(),
  fiscal_year_start: z.string(),
  created_at: z.string(),
  covered_kinds: z.array(z.string()),
  mapping: z.object({
    chart: z.enum(['SKR03', 'SKR04']),
    adviser_number: z.number(),
    client_number: z.number(),
    account_length: z.number(),
    reversal_style: z.enum(['general_reversal', 'reversed_booking']),
  }),
  totals: z.record(
    z.string(),
    z.object({ bookings: z.number(), debit_cents: z.number(), credit_cents: z.number() }),
  ),
  items: z.array(
    z.object({
      account_number: z.string(),
      contra_account_number: z.string(),
      tax_key: z.string().nullable(),
      side: z.enum(['debit', 'credit']),
      amount_cents: z.number(),
      document_date: z.string(),
      document_number: z.string(),
      is_reversal: z.boolean(),
    }),
  ),
  partners: z.array(
    z.object({
      account_number: z.string(),
      holder_kind: z.enum(['company', 'person']),
      name: z.string(),
      first_name: z.string().nullable(),
      street: z.string().nullable(),
      address_addition: z.string().nullable(),
      postal_code: z.string().nullable(),
      city: z.string().nullable(),
      country_code: z.string().nullable(),
      vat_id: z.string().nullable(),
    }),
  ),
});
type AccountingExport = z.infer<typeof exportSchema>;
type Partner = AccountingExport['partners'][number];

/** The wall-clock time in Berlin to the millisecond. Berlin's offset is whole minutes, so UTC names the seconds. */
function berlinTimeOf(instant: string): string {
  return formatBerlinLocalDateTime(instant) + new Date(instant).toISOString().slice(16, 23);
}

/** An address that states only some parts is passed on with the gaps, so the writer decides and nothing vanishes. */
function addressOf(partner: Partner): DatevPersonalAccount['address'] {
  const { street, address_addition: addition, postal_code: postalCode, city, country_code } = partner;
  if ([street, addition, postalCode, city, country_code].every((part) => part === null)) return null;
  return {
    street: street ?? '',
    addition: addition ?? '',
    postalCode: postalCode ?? '',
    city: city ?? '',
    countryCode: country_code ?? '',
  };
}

const bookingOf = (item: AccountingExport['items'][number], text: string): DatevBooking => ({
  amountCents: item.amount_cents,
  side: item.side,
  account: item.account_number,
  contraAccount: item.contra_account_number,
  taxKey: item.tax_key,
  documentDate: item.document_date,
  documentNumber: item.document_number,
  text,
  isReversal: item.is_reversal,
});

const personalAccountOf = (partner: Partner): DatevPersonalAccount => ({
  account: partner.account_number,
  holder:
    partner.holder_kind === 'company'
      ? { kind: 'company', name: partner.name }
      : { kind: 'person', lastName: partner.name, firstName: partner.first_name ?? '' },
  address: addressOf(partner),
  vatId: partner.vat_id,
});

type FailureOf<Result> = Extract<Result, { success: false }>;

/** Both files by name, or why the batch gives none. */
type ExportFilesResult =
  | { success: true; fileName: string; files: Record<string, Uint8Array> }
  /** The batch covers payments or supplier invoices, which no file carries yet. */
  | ActionFailure<'accounting_export_kind_not_supported'>
  /** The lines do not add up to the batch's control totals. */
  | ActionFailure<'accounting_export_totals_differ'>
  | (FailureOf<ReturnType<typeof writeBookingBatch>> & { file: 'bookings' })
  | (FailureOf<ReturnType<typeof writePersonalAccounts>> & { file: 'accounts' });

/**
 * The DATEV-format files of one batch of issued invoices: its bookings and its customers. Every value
 * comes from the batch, the time in the header too, so the same batch always gives the same bytes.
 */
export function accountingExportFiles(detail: unknown): ExportFilesResult {
  const batch = exportSchema.parse(detail);
  if (batch.covered_kinds.some((kind) => kind !== 'customer_invoice'))
    return { success: false, error: 'accounting_export_kind_not_supported' };

  const client = {
    chart: batch.mapping.chart,
    adviserNumber: batch.mapping.adviser_number,
    clientNumber: batch.mapping.client_number,
    accountLength: batch.mapping.account_length,
    fiscalYearStart: batch.fiscal_year_start,
    createdAt: berlinTimeOf(batch.created_at),
  };
  const nameOf = new Map(batch.partners.map((partner) => [partner.account_number, partner.name]));
  const bookings = writeBookingBatch({
    ...client,
    periodFrom: batch.period_from,
    periodTo: batch.period_to,
    label: `WerkFlow ${batch.number}`,
    reversalStyle: batch.mapping.reversal_style,
    // A name has at most 50 of the 60 characters. A person's first name could pass them, so it stays out.
    bookings: batch.items.map((item) => bookingOf(item, nameOf.get(item.account_number) ?? '')),
  });
  if (!bookings.success) return { ...bookings, file: 'bookings' };
  const stated = batch.totals.customer_invoice;
  if (
    bookings.totals.bookings !== stated?.bookings ||
    bookings.totals.debitCents !== stated.debit_cents ||
    bookings.totals.creditCents !== stated.credit_cents
  )
    return { success: false, error: 'accounting_export_totals_differ' };

  const accounts = writePersonalAccounts({ ...client, accounts: batch.partners.map(personalAccountOf) });
  if (!accounts.success) return { ...accounts, file: 'accounts' };
  return {
    success: true,
    fileName: `DATEV_${batch.number}_${batch.period_from}_${batch.period_to}.zip`,
    files: { [bookings.fileName]: bookings.bytes, [accounts.fileName]: accounts.bytes },
  };
}
