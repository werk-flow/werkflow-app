import { PRICE_QUANTITIES } from '@/lib/inventory/article-price-terms';
import type { PriceQuantity } from '@/lib/inventory/line-amount';
import { MAX_PRICE_CENTS } from '@/lib/price-catalog/money';
import { workLeadTargetSchema, type WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { CostBasis, HandedOn } from './billing-quantities';
import type { ChargingBasisKind } from './charging-basis';

// „Abrechnung prüfen“: per billing step the office hands on what of a job or
// project with an order, or with only an Abrechnungsgrundlage, is billable
// now, or excludes it with a reason
// (supabase/migrations/20271001090000_review_billable_work_per_billing_step.sql,
// supabase/migrations/20271105120000_bill_work_by_its_charging_basis.sql).
// A step never changes; a correction is a new step naming the one it corrects.

/** A person's approved time or travel on a job (lib/orders/billing-time.ts). */
export const TIME_SOURCE_KINDS = ['time', 'travel'] as const;
export type TimeSourceKind = (typeof TIME_SOURCE_KINDS)[number];
/** A line of an order's Auftragsumfang, or of a released change from an accepted Nachtragsangebot. */
const FIXED_PRICE_SOURCE_KINDS = ['auftragsumfang', 'nachtrag'] as const;
export const BILLING_SOURCE_KINDS = [
  ...FIXED_PRICE_SOURCE_KINDS,
  'material',
  ...TIME_SOURCE_KINDS,
  'festpreis',
] as const;
type BillingSourceKind = (typeof BILLING_SOURCE_KINDS)[number];

/** A Festpreis part is one Pauschale at the part's net amount, so its invoice line bills exactly that. */
export const FESTPREIS_UNIT = 'flat_rate';
/** An Abrechnungsgrundlage holds its Festpreis net, without a VAT rate: it bills at the standard rate. */
export const FESTPREIS_TAX_RATE_BASIS_POINTS = 1900;

export function isTimeKind(kind: string): kind is TimeSourceKind {
  return TIME_SOURCE_KINDS.some((candidate) => candidate === kind);
}

/** An order or change line: billed at its own frozen price, never at one the office enters. */
export function hasFixedPrice(kind: string): boolean {
  return FIXED_PRICE_SOURCE_KINDS.some((candidate) => candidate === kind);
}

/** An order, change or material line's id, a Festpreis version id, or `jobId:userId`. */
export const billingSourceIdSchema = z.union([
  uuidSchema,
  z.string().refine((value) => {
    const [jobId, userId, ...rest] = value.split(':');
    return rest.length === 0 && uuidSchema.safeParse(jobId).success && uuidSchema.safeParse(userId).success;
  }),
]);

/** The review page of a job or project. */
export function billingReviewHref(work: BillingWork): string {
  return `/auftraege/abrechnung/${work.targetType === 'job' ? 'auftrag' : 'projekt'}/${work.targetId}`;
}

export const BILLING_DECISIONS = ['billable', 'excluded'] as const;
export type BillingDecision = (typeof BILLING_DECISIONS)[number];

/** The job or project a review belongs to: the work its orders are bound to. */
export type BillingWork = WorkLeadTarget;

/** A net sale price per price quantity, with its VAT rate. */
export type BillingPrice = {
  unitPriceCents: number;
  priceQuantity: PriceQuantity;
  taxRateBasisPoints: number;
};

/** One source of the review with what earlier steps handed on, quantities in thousandths. */
export type BillingSource = {
  kind: Exclude<BillingSourceKind, 'festpreis'>;
  /** An order, change or material line's id, or a time source's `jobId:userId`. */
  id: string;
  /** An order or change line's printed number; null for material and time. */
  number: string | null;
  /** The text a position keeps: an order or change line's, an article's, „Arbeitszeit“ or „Fahrtzeit“. */
  name: string;
  /** The office's hint beside the name, kept in no position: the person whose time it is. */
  detail: string | null;
  unit: string;
  unitLabel: string;
  /** Ordered, for material used net of corrections, for time the approved hours. */
  available: number;
  handedOn: HandedOn;
  /**
   * An order or change line's price, fixed; material's and time's prefill from the price rules, null
   * without a sale price. Time a Zeitkorrektur lowered prefills the newest price a step billed it at.
   */
  price: BillingPrice | null;
  /** The Leistung whose rate prices time or travel, whose cost rate the step keeps; null otherwise. */
  rateLeistungId: string | null;
  /** Frozen billable time positions, including credits and corrections, for each price's balance. */
  heldAtPrices: (BillingPrice & { thousandths: number })[];
  /** The VAT rate a position takes: the order or change line's, or the article's. */
  taxRateBasisPoints: number;
  /** Material's cost per price quantity from its newest use, time's its rate's; null for an order or change line or none. */
  cost: CostBasis | null;
  /**
   * The price that already covers it: material planned from an order line is part of the
   * Auftragsumfang's, time and material of Festpreis work part of the Festpreis; null otherwise.
   */
  includedIn: 'auftragsumfang' | 'festpreis' | null;
  /** Material whose article is marked not billable. */
  notBillable: boolean;
};

/** A position of a saved step as the office reads it, its kept cost included. */
export type BillingStepPosition = BillingPrice & {
  id: string;
  sourceKind: BillingSourceKind;
  sourceId: string;
  name: string;
  /** The stored decimal, „2.500“. */
  quantity: string;
  unit: string;
  unitLabel: string;
  decision: BillingDecision;
  exclusionReason: string | null;
  amountCents: number;
  /** The person whose time or travel it bills; null for other sources. */
  detail: string | null;
  /** Its cost at `costBasis` by E1's line rule (`positionCostsCents`); null without a basis. */
  costCents: number | null;
  /** The cost per price quantity the step froze; a correction hands back at it. */
  costBasis: CostBasis | null;
};

export type BillingStep = {
  id: string;
  number: number;
  correctsStepId: string | null;
  createdAt: string;
  /** Null once the person's account is deleted. */
  createdBy: string | null;
  positions: BillingStepPosition[];
};

/**
 * The Festpreis of work without an order, by its newest Abrechnungsgrundlage version: billed at
 * most once in total, also in parts, each part an amount. Amounts in cents.
 */
export type FestpreisSource = {
  /** The newest version's id, which a part's position names. */
  id: string;
  version: number;
  /** What the price covers, which a part's position keeps as its name. */
  name: string;
  fixedPriceCents: number;
  /** What every step handed on of the work's Festpreis, of every version, in cents. */
  handedOn: HandedOn;
  taxRateBasisPoints: number;
  unitLabel: string;
};

/** A job's or project's review: its orders' lines or its Abrechnungsgrundlage, its material, its time and its steps. */
export type BillingReview = {
  work: BillingWork & {
    number: string;
    title: string;
    href: string;
    /** The work's customer; the invoice recipient can differ. */
    customer: { id: string; name: string } | null;
  };
  orders: { id: string; offerNumber: string; sources: BillingSource[] }[];
  projectOrdered: boolean;
  changes: { id: string; offerNumber: string; title: string; sources: BillingSource[] }[];
  /** The newest Abrechnungsgrundlage version of work without an order; null otherwise. */
  chargingBasis: { kind: ChargingBasisKind; version: number } | null;
  /** The Festpreis while the newest version is one; null otherwise. */
  festpreis: FestpreisSource | null;
  material: BillingSource[];
  /** Each person's approved time and travel on the work's jobs, and what steps handed on of it. */
  time: BillingSource[];
  /** The organization's time revision the approved time was read at; null when it was not read. */
  timeRevision: number | null;
  /** Time still missing from the step and the one affected job, or the project for several. */
  omittedTime: {
    withoutEnd: number;
    pending: number;
    targetType: BillingWork['targetType'];
    href: string;
  } | null;
  steps: BillingStep[];
};

/** Every source of a review in the page's order: order lines, change lines, material, time. */
export function reviewSources(
  review: Pick<BillingReview, 'orders' | 'changes' | 'material' | 'time'>,
): BillingSource[] {
  return [
    ...review.orders.flatMap((order) => order.sources),
    ...review.changes.flatMap((change) => change.sources),
    ...review.material,
    ...review.time,
  ];
}

/**
 * A reviewed position as E2c drafts an invoice from it: its source, quantity,
 * frozen net price and VAT rate, billable or excluded with its reason. The
 * type holds no cost and no person: a time or travel position's `sourceId` is
 * its job's id. A Festpreis position (`festpreis`) bills one Pauschale at a
 * part's amount; its `sourceId` is the id of the Abrechnungsgrundlage version
 * it billed, which never changes; a `nachtrag` position names its change line.
 */
export type ReviewedPosition = Omit<BillingStepPosition, 'costCents' | 'costBasis' | 'detail'> & {
  stepId: string;
  stepNumber: number;
};

const quantityTextSchema = z.string().regex(/^-?\d{1,9}(\.\d{1,3})?$/);

export const saveBillingStepSchema = z.object({
  work: workLeadTargetSchema,
  /** How many steps the page saw: a step another session saved meanwhile refuses this one. */
  expectedSteps: z.number().int().nonnegative(),
  /**
   * The Abrechnungsgrundlage version whose rates the page prefilled, on work without an order: a
   * version recorded meanwhile refuses the step. Null on work with an order.
   */
  expectedBasisVersion: z.number().int().positive().nullable().default(null),
  /** One key per pressed save: a retried press answers with the first step. */
  attemptKey: uuidSchema,
  /** A new step's decisions; empty for a correction. */
  positions: z
    .array(
      z.object({
        sourceKind: z.enum(BILLING_SOURCE_KINDS),
        sourceId: billingSourceIdSchema,
        quantity: quantityTextSchema,
        decision: z.enum(BILLING_DECISIONS),
        reason: z.string().trim().max(500).nullable(),
        /** The office's confirmed price of material, time or travel; an order or change line keeps its own. */
        unitPriceCents: z.number().int().nonnegative().max(MAX_PRICE_CENTS),
        priceQuantity: z.literal(PRICE_QUANTITIES),
      }),
    )
    .max(1000),
  /** A correction: what it hands back of which positions of the step it names, at their frozen prices. */
  correction: z
    .object({
      stepId: uuidSchema,
      handBack: z
        .array(z.object({ positionId: uuidSchema, quantity: quantityTextSchema }))
        .min(1)
        .max(1000),
    })
    .nullable(),
});
export type SaveBillingStepInput = z.input<typeof saveBillingStepSchema>;
