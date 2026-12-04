import { unitShortLabelOrStored } from '@/lib/inventory/article-terms-format';
import { skontoTiersSchema, type SkontoTier } from '@/lib/offers/skonto-tiers';
import { MAX_DISCOUNT_TENTHS, resolveCatalogPrice } from '@/lib/price-catalog/customer-conditions';
import { MAX_PRICE_CENTS } from '@/lib/price-catalog/money';
import { workLeadTargetSchema } from '@/lib/projects/work-lead-types';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// The Abrechnungsgrundlage: the order baseline of a job or project without an
// accepted offer, as versions that never change
// (supabase/migrations/20271003125000_record_the_charging_basis_of_work_without_an_offer.sql).
// „Nach Aufwand“ freezes the rates for the work's Auftraggeber on the day of
// the order; „Festpreis“ holds a net amount and its text. Either may carry
// „Skonto für Anzahlung“, by the offer's rule (lib/offers/skonto-tiers.ts),
// frozen with the version
// (supabase/migrations/20271003160000_record_skonto_tiers_with_the_charging_basis.sql).
// This module is the one rule that resolves the rates, by the
// Kundenkonditionen's own rule (lib/price-catalog/customer-conditions.ts).

export const CHARGING_BASIS_KINDS = ['nach_aufwand', 'festpreis'] as const;
export type ChargingBasisKind = (typeof CHARGING_BASIS_KINDS)[number];

export const CHARGING_BASIS_KIND_LABELS: Record<ChargingBasisKind, string> = {
  nach_aufwand: 'Nach Aufwand',
  festpreis: 'Festpreis',
};

/** How the work was ordered. */
export const ORDER_CHANNELS = ['telefon', 'email', 'vor_ort', 'schriftlich'] as const;
export type OrderChannel = (typeof ORDER_CHANNELS)[number];

export const ORDER_CHANNEL_LABELS: Record<OrderChannel, string> = {
  telefon: 'Telefon',
  email: 'E-Mail',
  vor_ort: 'Vor Ort',
  schriftlich: 'Schriftlich',
};

/** The largest Festpreis, net, as the database checks it: one billion euros. */
export const MAX_FIXED_PRICE_CENTS = 100_000_000_000;

const RATE_KINDS = ['arbeit', 'anfahrt'] as const;
const discount = z.number().int().min(0).max(MAX_DISCOUNT_TENTHS);
const cents = z.number().int().min(0).max(MAX_PRICE_CENTS);

/** What a „nach Aufwand“ snapshot is resolved from, as get_work_charging_inputs answers it. */
export const chargingInputsSchema = z.object({
  condition: z
    .object({
      id: uuidSchema,
      version: z.number().int().positive(),
      validFrom: z.iso.date(),
      materialDiscountTenths: discount,
      arbeitDiscountTenths: discount,
      anfahrtDiscountTenths: discount,
    })
    .nullable(),
  leistungen: z.array(
    z.object({
      id: uuidSchema,
      kind: z.enum(RATE_KINDS),
      number: z.string(),
      name: z.string(),
      unit: z.string(),
      taxRateBasisPoints: z.number().int(),
      /** Null when only the condition's own price applies that day. */
      priceVersionId: uuidSchema.nullable(),
      listPriceCents: cents.nullable(),
      ownPriceCents: cents.nullable(),
    }),
  ),
});
type ChargingInputs = z.infer<typeof chargingInputsSchema>;

/** One frozen rate: a Leistung of kind Arbeit or Anfahrt with its net price per unit for this customer. */
const chargingRateSchema = z.object({
  leistungId: uuidSchema,
  kind: z.enum(RATE_KINDS),
  number: z.string(),
  name: z.string(),
  unit: z.string(),
  unitLabel: z.string(),
  taxRateBasisPoints: z.number().int(),
  /** The Leistung's price version of the day, which never changes; null without a list price that day. */
  priceVersionId: uuidSchema.nullable(),
  listPriceCents: cents.nullable(),
  priceCents: cents,
  source: z.enum(['listenpreis', 'kundenkondition']),
});

/** A „nach Aufwand“ snapshot: the condition of the day, the material discount and every rate. */
export const chargingPricingSchema = z.object({
  condition: z
    .object({ id: uuidSchema, version: z.number().int().positive(), validFrom: z.iso.date() })
    .nullable(),
  /** Tenths of a percent off material at its list price; 0 for none. */
  materialDiscountTenths: discount,
  rates: z.array(chargingRateSchema),
});
export type ChargingPricing = z.infer<typeof chargingPricingSchema>;

/**
 * The snapshot of a day's inputs: each Leistung at the condition's own price,
 * else at its list price less the condition's discount for its kind, as a new
 * offer Position is priced; the material discount as the condition names it.
 */
export function resolveChargingPricing(inputs: ChargingInputs): ChargingPricing {
  const { condition } = inputs;
  return {
    condition: condition && { id: condition.id, version: condition.version, validFrom: condition.validFrom },
    materialDiscountTenths: condition?.materialDiscountTenths ?? 0,
    rates: inputs.leistungen.map((leistung) => {
      const resolved = resolveCatalogPrice({
        listPrice:
          leistung.listPriceCents === null
            ? null
            : { amountCents: leistung.listPriceCents, priceQuantity: 1 },
        lineKind: leistung.kind,
        condition: condition && {
          id: condition.id,
          version: condition.version,
          validFrom: condition.validFrom,
          discountTenths: {
            material: condition.materialDiscountTenths,
            arbeit: condition.arbeitDiscountTenths,
            anfahrt: condition.anfahrtDiscountTenths,
          },
          ownPriceCents: leistung.ownPriceCents,
        },
      });
      // The day's inputs hold only Leistungen with a list price or an own price, so one always applies.
      if (!resolved) throw new RangeError('A charging rate has neither a list price nor an own price.');
      return {
        leistungId: leistung.id,
        kind: leistung.kind,
        number: leistung.number,
        name: leistung.name,
        unit: leistung.unit,
        unitLabel: unitShortLabelOrStored(leistung.unit),
        taxRateBasisPoints: leistung.taxRateBasisPoints,
        priceVersionId: leistung.priceVersionId,
        listPriceCents: leistung.listPriceCents,
        priceCents: resolved.amountCents,
        source: resolved.source.kind,
      };
    }),
  };
}

/** What the office records; a version after the first names why it changes. */
export const recordChargingBasisSchema = z
  .object({
    target: workLeadTargetSchema,
    /** The newest version the form was filled from, 0 for none: a version recorded meanwhile refuses the save. */
    expectedVersion: z.number().int().min(0).max(2147483647),
    attemptKey: uuidSchema,
    reason: z.string().trim().max(2000),
    orderedByName: z.string().trim().min(1).max(200),
    orderedOn: z.iso.date(),
    orderChannel: z.enum(ORDER_CHANNELS),
    note: z.string().trim().max(2000),
    basis: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('nach_aufwand') }),
      z.object({
        kind: z.literal('festpreis'),
        fixedPriceCents: z.number().int().min(0).max(MAX_FIXED_PRICE_CENTS),
        fixedPriceText: z.string().trim().min(1).max(2000),
      }),
    ]),
    /** „Skonto für Anzahlung“ of this version, ordered by share; empty for none. */
    skontoTiers: skontoTiersSchema,
  })
  .refine((input) => input.expectedVersion === 0 || input.reason !== '', { path: ['reason'] });
export type RecordChargingBasisInput = z.input<typeof recordChargingBasisSchema>;

/** One recorded version as the office reads it. */
export type ChargingBasisVersion = {
  /** Stable: a version never changes, so a later reader may name it. */
  id: string;
  version: number;
  /** Why it replaced the one before; null for the first. */
  reason: string | null;
  basis:
    | { kind: 'nach_aufwand'; pricing: ChargingPricing }
    | { kind: 'festpreis'; fixedPriceCents: number; fixedPriceText: string };
  /** „Skonto für Anzahlung“ as recorded with this version, ordered by share; empty for none. */
  skontoTiers: SkontoTier[];
  orderedByName: string;
  orderedOn: string;
  orderChannel: OrderChannel;
  note: string;
  recordedAt: string;
  /** Null once the person's account is deleted. */
  recordedBy: string | null;
};

/** The section's state on a work: its versions, newest first, or a failed read; null where it does not apply. */
export type WorkChargingBases = { versions: ChargingBasisVersion[] } | 'failed';
