import { PRICE_QUANTITIES } from '@/lib/inventory/article-price-terms';
import type { PriceQuantity } from '@/lib/inventory/line-amount';
import { MAX_PRICE_CENTS } from '@/lib/price-catalog/money';
import { workLeadTargetSchema, type WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { CostBasis, HandedOn } from './billing-quantities';

// „Abrechnung prüfen“: per billing step the office hands on what of a job or
// project with an order is billable now, or excludes it with a reason
// (supabase/migrations/20271001090000_review_billable_work_per_billing_step.sql).
// A step never changes; a correction is a new step naming the one it corrects.

export const BILLING_SOURCE_KINDS = ['auftragsumfang', 'material'] as const;
type BillingSourceKind = (typeof BILLING_SOURCE_KINDS)[number];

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
  kind: BillingSourceKind;
  id: string;
  /** An order line's printed number; null for material. */
  number: string | null;
  name: string;
  unit: string;
  unitLabel: string;
  /** Ordered, or for material used net of corrections. */
  available: number;
  handedOn: HandedOn;
  /** An order line's price, fixed; material's prefill from the price rules, null without a sale price. */
  price: BillingPrice | null;
  /** The VAT rate a position takes: the order line's, or the article's. */
  taxRateBasisPoints: number;
  /** Material's cost per price quantity from its newest use; null for an order line or without a snapshot. */
  cost: CostBasis | null;
  /** Material planned from an order line is part of the Auftragsumfang's price. */
  inOrder: boolean;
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

/** A job's or project's review: its orders' lines, its material and its steps. */
export type BillingReview = {
  work: BillingWork & { number: string; title: string; href: string };
  orders: { id: string; offerNumber: string; sources: BillingSource[] }[];
  material: BillingSource[];
  steps: BillingStep[];
};

/**
 * A reviewed position as E2c drafts an invoice from it: its source, quantity,
 * frozen net price and VAT rate, billable or excluded with its reason. The
 * type holds no cost.
 */
export type ReviewedPosition = Omit<BillingStepPosition, 'costCents' | 'costBasis'> & {
  stepId: string;
  stepNumber: number;
};

const quantityTextSchema = z.string().regex(/^-?\d{1,9}(\.\d{1,3})?$/);

export const saveBillingStepSchema = z.object({
  work: workLeadTargetSchema,
  /** How many steps the page saw: a step another session saved meanwhile refuses this one. */
  expectedSteps: z.number().int().nonnegative(),
  /** One key per pressed save: a retried press answers with the first step. */
  attemptKey: uuidSchema,
  /** A new step's decisions; empty for a correction. */
  positions: z
    .array(
      z.object({
        sourceKind: z.enum(BILLING_SOURCE_KINDS),
        sourceId: uuidSchema,
        quantity: quantityTextSchema,
        decision: z.enum(BILLING_DECISIONS),
        reason: z.string().trim().max(500).nullable(),
        /** The office's confirmed price of material; an order line keeps its own. */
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
