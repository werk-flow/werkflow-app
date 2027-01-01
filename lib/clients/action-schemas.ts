import { Constants } from '@werkflow/database-types';
import { INVOICE_DELIVERY_OPTIONS } from '@/lib/clients/types';
import { contactEmailSchema } from '@/lib/clients/contact-email';
import { siteContactRoleSchema } from '@/lib/clients/site-roles';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// What the customer, contact and work-site actions (actions.ts) accept from the network.

export const nullableClientText = (maximum: number): z.ZodOptional<z.ZodNullable<z.ZodString>> =>
  z.string().max(maximum).nullish();

const contactFieldsSchema = z.object({
  name: z.string().max(300),
  role: nullableClientText(200),
  email: contactEmailSchema,
  phone: nullableClientText(100),
  notes: nullableClientText(10000),
  // The contact's Objekt and its role there come together or not at all.
  siteId: uuidSchema.nullish(),
  siteRole: siteContactRoleSchema.nullish(),
  isPrimary: z.boolean().optional(),
});

const siteFieldsSchema = z.object({
  name: z.string().max(300),
  street: nullableClientText(300),
  postalCode: nullableClientText(20),
  city: nullableClientText(200),
  sourceNumber: nullableClientText(100),
  accessNotes: nullableClientText(10000),
  notes: nullableClientText(10000),
  primaryContactId: uuidSchema.or(z.literal('')).nullish(),
  isPrimary: z.boolean().optional(),
});

const hasWholeSiteLink = (input: {
  siteId?: string | null | undefined;
  siteRole?: string | null | undefined;
}): boolean =>
  (input.siteId === undefined) === (input.siteRole === undefined) && !input.siteId === !input.siteRole;
/** An edit compares the address as a whole, so it never mixes the parts of two people's addresses. */
const hasWholeEditedAddress = (input: {
  street?: string | null | undefined;
  postalCode?: string | null | undefined;
  city?: string | null | undefined;
  expected?: object | undefined;
}): boolean =>
  !input.expected ||
  ((input.street === undefined) === (input.postalCode === undefined) &&
    (input.street === undefined) === (input.city === undefined));
export const createContactArgumentsSchema = z.object({
  attemptKey: uuidSchema,
  clientId: uuidSchema,
  input: contactFieldsSchema.refine(hasWholeSiteLink),
});
// What an edit opened with, as the reader returned it: a stored value may be older than today's rules.
const openedText = z.string().nullable();
export const openedClientSchema = z
  .strictObject({
    name: z.string(),
    clientType: z.enum(Constants.public.Enums.client_type),
    customerNumber: openedText,
    sourceNumber: openedText,
    email: openedText,
    invoiceEmail: openedText,
    invoiceDelivery: z.enum(INVOICE_DELIVERY_OPTIONS),
    phone: openedText,
    address: openedText,
    notes: openedText,
  })
  .partial();
const openedContactSchema = z
  .strictObject({
    name: z.string(),
    role: openedText,
    email: openedText,
    phone: openedText,
    notes: openedText,
    siteId: uuidSchema.nullable(),
    siteRole: siteContactRoleSchema.nullable(),
    isPrimary: z.boolean(),
  })
  .partial();
const openedSiteSchema = z
  .strictObject({
    name: z.string(),
    street: openedText,
    postalCode: openedText,
    city: openedText,
    sourceNumber: openedText,
    accessNotes: openedText,
    notes: openedText,
    primaryContactId: uuidSchema.nullable(),
    isPrimary: z.boolean(),
  })
  .partial();
export const updateContactArgumentsSchema = z.object({
  contactId: uuidSchema,
  input: contactFieldsSchema
    .partial()
    .extend({ isActive: z.boolean().optional(), expected: openedContactSchema.optional() })
    .refine(hasWholeSiteLink),
});
export const createSiteArgumentsSchema = z.object({
  attemptKey: uuidSchema,
  clientId: uuidSchema,
  input: siteFieldsSchema,
});
export const updateSiteArgumentsSchema = z.object({
  siteId: uuidSchema,
  input: siteFieldsSchema
    .partial()
    .extend({ isActive: z.boolean().optional(), expected: openedSiteSchema.optional() })
    .refine(hasWholeEditedAddress),
});
