import { isInventoryUnitCode } from '@/lib/inventory/units';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { paymentTermsFields, paymentTermsHold } from './customer-payment-terms';
import { draftLineSourceRefSchema } from './line-sources';
import {
  INSTALMENT_WORK_KINDS,
  INVOICE_REFERENCE_MAX_LENGTH,
  INVOICE_TAX_RATES,
  MAX_DEDUCTED_INSTALMENTS,
  MAX_INVOICE_UNIT_PRICE_CENTS,
  invoiceKindSchema,
  invoiceWorkKindSchema,
  billsWorkChain,
} from './types';

// The inputs of the invoice actions. The editor checks the same limits before
// it submits; the server parses every input again, and the table checks
// repeat them.

export const createInvoiceSchema = z
  .object({
    /** One key per opening of the create dialog: a retried press returns the first draft. */
    attemptKey: uuidSchema,
    clientId: uuidSchema,
    work: z.object({ kind: invoiceWorkKindSchema, id: uuidSchema }).nullable(),
    kind: invoiceKindSchema.default('rechnung'),
  })
  // An instalment and a Schlussrechnung bill one Auftrag or Projekt; the database refuses it otherwise too.
  .refine(
    ({ kind, work }) =>
      !billsWorkChain(kind) ||
      (work !== null && INSTALMENT_WORK_KINDS.some((workKind) => workKind === work.kind)),
  );
export type CreateInvoiceInput = z.input<typeof createInvoiceSchema>;

const isoDate = z.iso.date();

const lineSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000),
  quantity: z.string().regex(/^-?\d{1,9}(?:\.\d{1,3})?$/),
  unit: z.string().refine(isInventoryUnitCode),
  unitPriceCents: z.number().int().min(0).max(MAX_INVOICE_UNIT_PRICE_CENTS),
  priceQuantity: z.literal([1, 10, 100, 1000]),
  taxRateBasisPoints: z.literal(INVOICE_TAX_RATES),
  /** The Leistung, article or reviewed position the line came from; the database refuses one of another organization or work. */
  source: draftLineSourceRefSchema.nullable().default(null),
});

const termsSchema = z
  .object({
    serviceStart: isoDate.nullable(),
    serviceEnd: isoDate.nullable(),
    ...paymentTermsFields,
    orderReference: z.string().trim().max(INVOICE_REFERENCE_MAX_LENGTH),
    buyerReference: z.string().trim().max(INVOICE_REFERENCE_MAX_LENGTH),
    openingText: z.string().trim().max(4000),
    closingText: z.string().trim().max(4000),
  })
  .refine(
    (terms) =>
      (terms.serviceStart === null) === (terms.serviceEnd === null) &&
      (terms.serviceStart === null || terms.serviceEnd === null || terms.serviceEnd >= terms.serviceStart),
  )
  .refine(paymentTermsHold);

export const saveInvoiceDraftSchema = z.object({
  invoiceId: uuidSchema,
  expectedVersion: z.number().int().min(1),
  /** One key per save press: a retried press answers with the first save. */
  attemptKey: uuidSchema,
  terms: termsSchema,
  lines: z.array(lineSchema).max(500),
});
export type SaveInvoiceDraftInput = z.input<typeof saveInvoiceDraftSchema>;

export const deleteInvoiceDraftSchema = z.object({
  invoiceId: uuidSchema,
  expectedVersion: z.number().int().min(1),
  attemptKey: uuidSchema,
});
export type DeleteInvoiceDraftInput = z.input<typeof deleteInvoiceDraftSchema>;

export const issueInvoiceSchema = z.object({
  invoiceId: uuidSchema,
  expectedVersion: z.number().int().min(1),
  /** One key per opening of the issue dialog: a retried press answers with the first issue. */
  attemptKey: uuidSchema,
  /** A Schlussrechnung's instalments the office saw deducted; the issue refuses another set. */
  deductedInvoiceIds: z.array(uuidSchema).max(MAX_DEDUCTED_INSTALMENTS).optional(),
  /** The Skonto für Anzahlung the office saw come off, or null for none; the issue refuses another. */
  expectedSkontoBasisPoints: z.number().int().min(1).max(10_000).nullable().optional(),
});
export type IssueInvoiceInput = z.input<typeof issueInvoiceSchema>;

export const setPrepaymentSkontoSchema = z.object({
  invoiceId: uuidSchema,
  /** One key per press: a retried press answers with the first change. */
  attemptKey: uuidSchema,
  /** True removes the Skonto für Anzahlung from this Schlussrechnung, false takes it back. */
  removed: z.boolean(),
});
export type SetPrepaymentSkontoInput = z.input<typeof setPrepaymentSkontoSchema>;

export const fileInvoiceOriginalSchema = z.object({ invoiceId: uuidSchema });
export type FileInvoiceOriginalInput = z.input<typeof fileInvoiceOriginalSchema>;
