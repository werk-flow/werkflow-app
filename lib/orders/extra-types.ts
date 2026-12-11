import { offerStatusSchema } from '@/lib/offers/types';
import { MAX_PRICE_CENTS } from '@/lib/price-catalog/money';
import type { WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { Constants, type Database } from '@werkflow/database-types';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { ChargingBasisVersion } from './charging-basis';

// A Nachtrag: a Regie- oder Änderungsnachweis on work with an order
// (supabase/migrations/20271003120000_record_an_extra_as_a_nachtrag.sql). The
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
  withdrawn: 'Zurückgezogen',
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

/** The badge variant of each price status and decision, wherever a Nachtrag shows them. */
export const EXTRA_PRICE_BADGE = {
  unpriced: 'warning',
  priced: 'secondary',
  agreed: 'success',
  disputed: 'destructive',
} as const satisfies Record<ExtraPriceStatus, string>;
export const EXTRA_DECISION_BADGE = {
  open: 'outline',
  released: 'success',
  declined: 'secondary',
} as const satisfies Record<ExtraDecision, string>;

export const EXTRA_EVENT_LABELS: Readonly<Record<ExtraEventType, string>> = {
  reported: 'Gemeldet',
  confirmed: 'Fachlich bestätigt',
  returned: 'Zurückgegeben',
  withdrawn: 'Nachweis zurückgezogen',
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

const priceSchema = z.object({
  priceStatus: z.enum(Constants.public.Enums.order_extra_price_status),
  amountCents: z.number().int().nullable(),
});

const officeEventSchema = z.object({
  id: uuidSchema,
  type: z.enum(Constants.public.Enums.order_extra_event_type),
  reason: z.string().nullable(),
  createdAt: z.string(),
  revisionNumber: z.number().int().positive(),
  actor: personSchema,
  ...priceSchema.shape,
});

/** get_work_extras, for Admin and Büro. */
export const officeExtrasSchema = z
  .array(
    z.object({
      id: uuidSchema,
      artifactId: uuidSchema,
      version: z.number().int().positive(),
      leadState: z.enum(Constants.public.Enums.order_extra_lead_state),
      decision: z.enum(Constants.public.Enums.order_extra_decision),
      ...priceSchema.shape,
      createdAt: z.string(),
      revisionNumber: z.number().int().positive(),
      title: z.string(),
      changeDescription: z.string(),
      requestedBy: z.string(),
      authorizationState: z.enum(Constants.public.Enums.work_artifact_change_authorization_state),
      authorizedBy: z.string().nullable(),
      authorizationChannel: z
        .enum(Constants.public.Enums.work_artifact_change_authorization_channel)
        .nullable(),
      authorizedOn: z.iso.date().nullable(),
      priceBasis: z.enum(Constants.public.Enums.work_artifact_change_price_basis).nullable(),
      scheduleImpact: z.string().nullable(),
      // Each list holds at most LIST_ROW_CAP + 1 entries; one more than the cap is an overflow.
      events: z.array(officeEventSchema).max(LIST_ROW_CAP),
      /** Its Nachtragsangebote, oldest first; `current` prices the revision the Nachtrag reports now. */
      offers: z
        .array(
          z.object({
            offerId: uuidSchema,
            offerNumber: z.string(),
            status: offerStatusSchema,
            current: z.boolean(),
          }),
        )
        .max(LIST_ROW_CAP),
    }),
  )
  .max(LIST_ROW_CAP);

type OfficeExtraRow = z.infer<typeof officeExtrasSchema>[number];

/** A Nachtrag as Admin and Büro read it, with its price and every step, each with who took it. */
export type OfficeOrderExtra = Omit<OfficeExtraRow, 'events'> & {
  events: (Omit<OfficeExtraRow['events'][number], 'actor'> & { actorName: string | null })[];
};

/**
 * The Nachträge of one job or project, for Admin and Büro; `ordered` when an
 * order is their baseline, false on a Festpreis Abrechnungsgrundlage.
 */
export type WorkExtras = { work: WorkLeadTarget; items: OfficeOrderExtra[]; ordered: boolean };

/**
 * get_artifact_extra_state: where a Nachweis's Nachtrag stands, as the field
 * worker and the project lead read it. Zod drops any key the type has no
 * place for, so no price, version or office step reaches them
 * (lib/orders/extra-types.test.ts).
 */
export const fieldExtraStateSchema = z
  .object({
    leadState: z.enum(Constants.public.Enums.order_extra_lead_state),
    decision: z.enum(Constants.public.Enums.order_extra_decision),
    returnReason: z.string().nullable(),
  })
  .nullable();

export type FieldExtraState = NonNullable<z.infer<typeof fieldExtraStateSchema>>;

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

/** A press on a Nachtrag that takes no input: „Nachtragsangebot erstellen“ and „Nach Aufwand vereinbaren“. */
export const extraPressSchema = z.object({
  extraId: uuidSchema,
  /** The version the office saw: a step another session took since then refuses the press. */
  expectedVersion: z.number().int().positive(),
  /** One key per press: a retried press answers its first result. */
  attemptKey: uuidSchema,
});
export type ExtraPressInput = z.input<typeof extraPressSchema>;

/**
 * Whether the Nachtrag is agreed „nach Aufwand“ now: „Mit dem Kunden
 * vereinbart“ without an amount, which the database writes only with the
 * rates it froze (agree_order_extra_time_and_material).
 */
export function agreedTimeAndMaterial(extra: Pick<OfficeOrderExtra, 'priceStatus' | 'amountCents'>): boolean {
  return extra.priceStatus === 'agreed' && extra.amountCents === null;
}

/**
 * Whether the revision the Nachtrag reports froze its rates „nach Aufwand“: its
 * history holds that agreement, an agreed step without an amount. A later
 * price step keeps the rates, and the revision takes no Nachtragsangebot.
 */
export function ratesFrozen(extra: Pick<OfficeOrderExtra, 'events' | 'revisionNumber'>): boolean {
  return extra.events.some(
    (event) =>
      event.type === 'agreed' && event.amountCents === null && event.revisionNumber === extra.revisionNumber,
  );
}

/** Whether the revision the Nachtrag reports has a Nachtragsangebot open or accepted. */
export function offeredNow(extra: Pick<OfficeOrderExtra, 'offers'>): boolean {
  return extra.offers.some(
    (offer) =>
      offer.current &&
      (offer.status === 'entwurf' || offer.status === 'gesendet' || offer.status === 'angenommen'),
  );
}

/**
 * What a new Nachtragsangebot needs of its work, from the reads its page
 * already does: a baseline, an order or a Festpreis as the newest
 * Abrechnungsgrundlage, and a customer. create_extra_offer checks both again.
 */
export type ExtraOfferWork = { baseline: boolean; customer: boolean };

/**
 * The pre-check of a new Nachtragsangebot from the page's reads: whether an
 * order applies, the work's Abrechnungsgrundlage versions, newest first, and
 * whether it has a customer of its own. A read that failed (null) leaves its
 * half to create_extra_offer's own check.
 */
export function extraOfferWork(input: {
  ordered: boolean;
  versions: readonly Pick<ChargingBasisVersion, 'basis'>[] | null;
  customer: boolean | null;
}): ExtraOfferWork {
  return {
    baseline: input.ordered || input.versions === null || input.versions[0]?.basis.kind === 'festpreis',
    customer: input.customer ?? true,
  };
}

/**
 * Whether the office may start a Nachtragsangebot for the Nachtrag, or why
 * not: 'none' when the Nachtrag takes none, being withdrawn or declined, or
 * its revision having one open or accepted or its rates „nach Aufwand“ frozen.
 * One of an earlier revision can no longer be accepted and blocks nothing.
 */
export function newExtraOffer(
  extra: Pick<OfficeOrderExtra, 'leadState' | 'decision' | 'offers' | 'events' | 'revisionNumber'>,
  work: ExtraOfferWork,
): 'ready' | 'no_baseline' | 'no_customer' | 'none' {
  if (extra.leadState === 'withdrawn' || extra.decision === 'declined') return 'none';
  if (offeredNow(extra) || ratesFrozen(extra)) return 'none';
  if (!work.baseline) return 'no_baseline';
  return work.customer ? 'ready' : 'no_customer';
}
