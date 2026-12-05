import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { invoiceKindSchema } from './types';

// The organization's invoice settings: its number series, the series each
// kind issues from, and the default Zahlungsziel and Skonto of a new draft
// (supabase/migrations/20271105100002_issue_each_invoice_kind_from_its_number_series.sql).
// The database formats the numbers; the forms only edit the parts.

const invoiceTermsValuesSchema = z
  .object({
    paymentDueDays: z.number().int().min(0).max(365),
    discountDays: z.number().int().min(1).nullable(),
    discountBasisPoints: z.number().int().min(1).max(9999).nullable(),
  })
  .refine(
    (values) =>
      (values.discountDays === null) === (values.discountBasisPoints === null) &&
      (values.discountDays === null || values.discountDays <= values.paymentDueDays),
  );
export type InvoiceTermsValues = z.output<typeof invoiceTermsValuesSchema>;

export const saveInvoiceSettingsSchema = z.object({
  /** The organization whose settings the form shows: a save after a switch to another one is refused. */
  organizationId: uuidSchema,
  /** 0 while none are saved. */
  expectedVersion: z.number().int().min(0),
  settings: invoiceTermsValuesSchema,
});
export type SaveInvoiceSettingsInput = z.input<typeof saveInvoiceSettingsSchema>;

/** The default terms as the page shows them, with „Rechnungen brauchen Freigabe“. */
export const invoiceSettingsSchema = z.object({
  version: z.number().int().min(0),
  paymentDueDays: z.number().int(),
  discountDays: z.number().int().nullable(),
  discountBasisPoints: z.number().int().nullable(),
  /** „Rechnungen brauchen Freigabe“: only an Admin issues and cancels (lib/invoices/release.ts). */
  releaseRequired: z.boolean(),
});
export type InvoiceSettings = z.output<typeof invoiceSettingsSchema>;

const numberSeriesValuesSchema = z.object({
  name: z.string().trim().min(1).max(60),
  /** Letters, digits and . _ / - only, so a number never holds a space. */
  numberPrefix: z.string().regex(/^[A-Za-z0-9._/-]{0,20}$/),
  /** With the year, a number reads <prefix><year>-<n> and n restarts each year. */
  numberWithYear: z.boolean(),
  numberMinDigits: z.number().int().min(1).max(10),
  /**
   * The database's bound: a series at 999,999,999 is used up and issues nothing. An unused series takes
   * a lower start here. Once a series has issued, a save keeps its number: a series with the year issues
   * again from 1 in the next Berlin year, one without the year never again.
   */
  nextNumber: z.number().int().min(1).max(999_999_999),
  /** The Berlin year the series was read in; the save refuses a year-based series read in another. */
  numberYear: z.number().int(),
  active: z.boolean(),
});
export type NumberSeriesValues = z.output<typeof numberSeriesValuesSchema>;

export const saveInvoiceNumberSeriesSchema = z.object({
  organizationId: uuidSchema,
  /** Null adds a series. */
  series: z.object({ id: uuidSchema, expectedVersion: z.number().int().min(1) }).nullable(),
  values: numberSeriesValuesSchema,
});
export type SaveInvoiceNumberSeriesInput = z.input<typeof saveInvoiceNumberSeriesSchema>;

export const deleteInvoiceNumberSeriesSchema = z.object({
  organizationId: uuidSchema,
  seriesId: uuidSchema,
  expectedVersion: z.number().int().min(1),
});
export type DeleteInvoiceNumberSeriesInput = z.input<typeof deleteInvoiceNumberSeriesSchema>;

/** The series of every kind: an enum-keyed record needs each kind. */
const kindSeriesSchema = z.record(invoiceKindSchema, uuidSchema);
export type KindSeries = z.output<typeof kindSeriesSchema>;

export const setInvoiceKindSeriesSchema = z.object({ organizationId: uuidSchema, kinds: kindSeriesSchema });
export type SetInvoiceKindSeriesInput = z.input<typeof setInvoiceKindSeriesSchema>;

/** A series as the page shows it, with the number its next invoice issued today takes. */
const invoiceNumberSeriesSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  numberPrefix: z.string(),
  numberWithYear: z.boolean(),
  numberMinDigits: z.number().int(),
  nextNumber: z.number().int(),
  /** Null once the series is used up: issue_invoice takes no further number. */
  nextInvoiceNumber: z.string().nullable(),
  /** From its first issued invoice on the series keeps its format and is never removed. */
  numbersFixed: z.boolean(),
  active: z.boolean(),
  version: z.number().int(),
});
export type InvoiceNumberSeries = z.output<typeof invoiceNumberSeriesSchema>;

export const invoiceNumberingSchema = z.object({
  series: z.array(invoiceNumberSeriesSchema),
  kinds: kindSeriesSchema,
  /** The Berlin year the previews are for, which a save sends back. */
  numberYear: z.number().int(),
});
export type InvoiceNumbering = z.output<typeof invoiceNumberingSchema>;

/** The number an invoice's issue, or its Stornorechnung, would take now, and whether only an Admin issues. */
export const nextInvoiceNumberSchema = z.object({
  /** Null once the series is used up. */
  nextInvoiceNumber: z.string().nullable(),
  releaseRequired: z.boolean(),
});
export type NextInvoiceNumber = z.output<typeof nextInvoiceNumberSchema>;
