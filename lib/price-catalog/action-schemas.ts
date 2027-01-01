import { OFFERED_INVENTORY_UNITS } from '@/lib/inventory/units';
import { INVOICE_TAX_RATES } from '@/lib/invoices/types';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { MAX_CONDITION_LEISTUNG_PRICES, MAX_DISCOUNT_TENTHS } from './customer-conditions';
import { MAX_PRICE_CENTS } from './money';
import { MAX_PACKAGE_LINES } from './packages';
import { MAX_TEXT_BLOCK_CHARACTERS, TEXT_BLOCK_KINDS } from './text-blocks';
import { LEISTUNG_TAX_RATES, leistungKindSchema } from './types';

// The inputs of the Leistung actions. The forms check the same limits before
// they submit; the server parses every input again.

const amountCents = z.number().int().min(0).max(MAX_PRICE_CENTS);

/** A unit the forms offer: a code of E1's list that is not retired. */
const offeredUnitSchema = z
  .string()
  .refine((code) => OFFERED_INVENTORY_UNITS.some((unit) => unit.code === code));

const leistungFieldsSchema = z.object({
  leistungNumber: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000),
  kind: leistungKindSchema,
  unit: offeredUnitSchema,
  taxRateBasisPoints: z.literal(LEISTUNG_TAX_RATES),
});

const priceFieldsSchema = z.object({
  validFrom: z.iso.date(),
  salePriceCents: amountCents,
  costRateCents: amountCents.nullable(),
});

export const createLeistungSchema = leistungFieldsSchema.extend(priceFieldsSchema.shape);
// A Leistung's unit stays as created: its prices, customers' own prices and Pakete count in it.
// Only the new value is normalized. The comparison needs the exact value the list read.
const editable = leistungFieldsSchema.shape;
export const updateLeistungSchema = z.object({
  leistungId: uuidSchema,
  leistungNumber: z.object({ _expected: z.string().max(40), value: editable.leistungNumber }).optional(),
  name: z.object({ _expected: z.string().max(200), value: editable.name }).optional(),
  description: z.object({ _expected: z.string().max(4000), value: editable.description }).optional(),
  kind: z.object({ _expected: leistungKindSchema, value: editable.kind }).optional(),
  taxRateBasisPoints: z
    .object({ _expected: z.number().int(), value: editable.taxRateBasisPoints })
    .optional(),
});
export const addLeistungPriceSchema = priceFieldsSchema.extend({ leistungId: uuidSchema });
export const setLeistungArchivedSchema = z.object({ leistungId: uuidSchema, archived: z.boolean() });

const discountTenths = z.number().int().min(0).max(MAX_DISCOUNT_TENTHS);

/** A new version of a customer's conditions: the whole set, from its first day on. */
export const recordCustomerConditionSchema = z.object({
  clientId: uuidSchema,
  /** The newest version the form was filled from, 0 for none: another session's version meanwhile refuses this one. */
  expectedVersion: z.number().int().min(0),
  /** One key per opening of the dialog: a retried press answers with the first version. */
  attemptKey: uuidSchema,
  validFrom: z.iso.date(),
  discountTenths: z.object({ material: discountTenths, arbeit: discountTenths, anfahrt: discountTenths }),
  leistungPrices: z
    .array(z.object({ leistungId: uuidSchema, salePriceCents: amountCents }))
    .max(MAX_CONDITION_LEISTUNG_PRICES)
    .refine((prices) => new Set(prices.map((price) => price.leistungId)).size === prices.length),
});

const quantity = z.string().regex(/^-?\d{1,9}(?:\.\d{1,3})?$/);

/** A Paket line: an article or a Leistung with a quantity, or a free line with its own values. */
const packageLineSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('article'), articleId: uuidSchema, quantity }),
  z.object({ kind: z.literal('leistung'), leistungId: uuidSchema, quantity }),
  z.object({
    kind: z.literal('free'),
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().max(2000),
    unit: offeredUnitSchema,
    quantity,
    unitPriceCents: amountCents,
    taxRateBasisPoints: z.literal(INVOICE_TAX_RATES),
  }),
]);

/** A new version of a Paket; a new Paket names no id and version 0. */
export const savePackageSchema = z
  .object({
    packageId: uuidSchema.nullable(),
    /** The version the form was filled from: another session's version meanwhile refuses this one. */
    expectedVersion: z.number().int().min(0),
    /** One key per opening of the dialog: a retried press answers with the first version. */
    attemptKey: uuidSchema,
    name: z.string().trim().min(1).max(200),
    lines: z.array(packageLineSchema).min(1).max(MAX_PACKAGE_LINES),
  })
  .refine((input) => (input.packageId === null) === (input.expectedVersion === 0));
export const setPackageArchivedSchema = z.object({ packageId: uuidSchema, archived: z.boolean() });
/** A Paket to insert into an offer, priced for the offer's customer. */
export const readOfferPackageSchema = z.object({ offerId: uuidSchema, packageId: uuidSchema });

/** A new Textbaustein, or the next version of one at the version its form was filled from. */
export const saveTextBlockSchema = z
  .object({
    /** The organization that rendered the form: another active one meanwhile refuses the save. */
    organizationId: uuidSchema,
    textBlockId: uuidSchema.nullable(),
    expectedVersion: z.number().int().min(0),
    /** One key per text: a press repeated after a lost answer answers the first save. */
    attemptKey: uuidSchema,
    kind: z.enum(TEXT_BLOCK_KINDS),
    name: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(MAX_TEXT_BLOCK_CHARACTERS),
  })
  .refine((input) => (input.textBlockId === null) === (input.expectedVersion === 0));
export const setTextBlockArchivedSchema = z.object({ textBlockId: uuidSchema, archived: z.boolean() });

export type LeistungFieldsInput = z.input<typeof leistungFieldsSchema>;
export type CreateLeistungInput = z.input<typeof createLeistungSchema>;
export type UpdateLeistungInput = z.input<typeof updateLeistungSchema>;
export type AddLeistungPriceInput = z.input<typeof addLeistungPriceSchema>;
export type SetLeistungArchivedInput = z.input<typeof setLeistungArchivedSchema>;
export type RecordCustomerConditionInput = z.input<typeof recordCustomerConditionSchema>;
export type SavePackageInput = z.input<typeof savePackageSchema>;
export type PackageLineInput = z.input<typeof packageLineSchema>;
export type SetPackageArchivedInput = z.input<typeof setPackageArchivedSchema>;
export type ReadOfferPackageInput = z.input<typeof readOfferPackageSchema>;
export type SaveTextBlockInput = z.input<typeof saveTextBlockSchema>;
export type SetTextBlockArchivedInput = z.input<typeof setTextBlockArchivedSchema>;
