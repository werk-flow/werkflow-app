import { MAX_PRICE_CENTS } from '@/lib/price-catalog/money';
import { Constants, type Database } from '@/lib/supabase/database.types';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// A Nachtrag: a Regie- oder Änderungsnachweis on work with an order
// (supabase/migrations/20271001200000_record_an_extra_as_a_nachtrag.sql). The
// field reports it with the Nachweis, the project lead confirms or returns it,
// Admin and Büro price, release, dispute or decline it. WerkFlow records
// these facts and internal decisions; no label says the customer owes a price.

type Enums = Database['public']['Enums'];
export type ExtraLeadState = Enums['order_extra_lead_state'];
export type ExtraDecision = Enums['order_extra_decision'];
export type ExtraPriceStatus = Enums['order_extra_price_status'];
export type ExtraEventType = Enums['order_extra_event_type'];
export type ExtraAuthorizationChannel = Enums['work_artifact_change_authorization_channel'];
export type ExtraPriceBasis = Enums['work_artifact_change_price_basis'];

export const EXTRA_LEAD_STATE_LABELS: Readonly<Record<ExtraLeadState, string>> = {
  reported: 'Gemeldet',
  confirmed: 'Fachlich bestätigt',
  returned: 'Zurückgegeben',
};

export const EXTRA_DECISION_LABELS: Readonly<Record<ExtraDecision, string>> = {
  open: 'Offen',
  released: 'Freigegeben',
  declined: 'Abgelehnt',
};

export const EXTRA_PRICE_STATUS_LABELS: Readonly<Record<ExtraPriceStatus, string>> = {
  unpriced: 'Nicht bepreist',
  priced: 'Bepreist',
  agreed: 'Mit dem Kunden vereinbart',
  disputed: 'Strittig',
};

export const EXTRA_EVENT_LABELS: Readonly<Record<ExtraEventType, string>> = {
  reported: 'Gemeldet',
  confirmed: 'Fachlich bestätigt',
  returned: 'Zurückgegeben',
  priced: 'Bepreist',
  agreed: 'Mit dem Kunden vereinbart',
  released: 'Freigegeben',
  disputed: 'Als strittig markiert',
  declined: 'Abgelehnt',
};

export const EXTRA_AUTHORIZATION_CHANNEL_LABELS: Readonly<Record<ExtraAuthorizationChannel, string>> = {
  verbal: 'Mündlich',
  written_on_record: 'Schriftlich auf dem Nachweis',
};

export const EXTRA_PRICE_BASIS_LABELS: Readonly<Record<ExtraPriceBasis, string>> = {
  time_and_material: 'Nach Aufwand',
  agreed_price: 'Preis vereinbart',
};

const personSchema = z
  .object({ firstName: z.string().nullable(), lastName: z.string().nullable(), email: z.string().nullable() })
  .nullable();

const fieldEventSchema = z.object({
  id: uuidSchema,
  type: z.enum(Constants.public.Enums.order_extra_event_type),
  reason: z.string().nullable(),
  createdAt: z.string(),
  revisionNumber: z.number().int().positive(),
  actor: personSchema,
});

const fieldExtraSchema = z.object({
  id: uuidSchema,
  artifactId: uuidSchema,
  version: z.number().int().positive(),
  leadState: z.enum(Constants.public.Enums.order_extra_lead_state),
  decision: z.enum(Constants.public.Enums.order_extra_decision),
  createdAt: z.string(),
  revisionNumber: z.number().int().positive(),
  title: z.string(),
  changeDescription: z.string(),
  requestedBy: z.string(),
  authorizationState: z.enum(Constants.public.Enums.work_artifact_change_authorization_state),
  authorizedBy: z.string().nullable(),
  authorizationChannel: z.enum(Constants.public.Enums.work_artifact_change_authorization_channel).nullable(),
  authorizedOn: z.iso.date().nullable(),
  priceBasis: z.enum(Constants.public.Enums.work_artifact_change_price_basis).nullable(),
  scheduleImpact: z.string().nullable(),
});

const priceSchema = z.object({
  priceStatus: z.enum(Constants.public.Enums.order_extra_price_status),
  amountCents: z.number().int().nullable(),
});

/** get_work_extras without prices: Zod drops any key the field type has no place for. */
export const fieldExtrasSchema = z.array(fieldExtraSchema.extend({ events: z.array(fieldEventSchema) }));

/** get_work_extras with prices, for Admin and Büro. */
export const officeExtrasSchema = z.array(
  fieldExtraSchema.extend({
    ...priceSchema.shape,
    events: z.array(fieldEventSchema.extend(priceSchema.shape)),
  }),
);

type ExtraEvent<Event> = Omit<Event, 'actor'> & { actorName: string | null };
type ExtraOf<Extra extends { events: readonly object[] }> = Omit<Extra, 'events'> & {
  events: ExtraEvent<Extra['events'][number]>[];
};

/**
 * A Nachtrag as the field worker and the project lead read it: the facts the
 * Nachweis recorded and the lead's and office's decisions, never a price
 * status, an amount or a price step (lib/orders/extra-types.test.ts).
 */
export type FieldOrderExtra = ExtraOf<z.infer<typeof fieldExtrasSchema>[number]>;

/** A Nachtrag as Admin and Büro read it, with its price and every step. */
export type OfficeOrderExtra = ExtraOf<z.infer<typeof officeExtrasSchema>[number]>;

/** The office's steps on a Nachtrag. */
export const OFFICE_EXTRA_STEPS = ['priced', 'agreed', 'released', 'disputed', 'declined'] as const;
export type OfficeExtraStep = (typeof OFFICE_EXTRA_STEPS)[number];

const reasonSchema = z.string().trim().min(3).max(1000);

export const decideExtraSchema = z.discriminatedUnion('step', [
  z.object({
    step: z.enum(['priced', 'agreed']),
    extraId: uuidSchema,
    expectedVersion: z.number().int().positive(),
    attemptKey: uuidSchema,
    /** The net amount in cents. */
    amountCents: z.number().int().min(0).max(MAX_PRICE_CENTS),
  }),
  z.object({
    step: z.literal('released'),
    extraId: uuidSchema,
    expectedVersion: z.number().int().positive(),
    attemptKey: uuidSchema,
    reason: reasonSchema.optional(),
  }),
  z.object({
    step: z.enum(['disputed', 'declined']),
    extraId: uuidSchema,
    expectedVersion: z.number().int().positive(),
    attemptKey: uuidSchema,
    reason: reasonSchema,
  }),
]);
export type DecideExtraInput = z.input<typeof decideExtraSchema>;

/** One step's input without the attempt key, which each press adds. */
export type OfficeExtraStepInput = DecideExtraInput extends infer Input
  ? Input extends DecideExtraInput
    ? Omit<Input, 'attemptKey'>
    : never
  : never;
