'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import type { PriceQuantity } from '@/lib/inventory/line-amount';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { heldBalance } from './billing-form';
import { parseQuantityInput, positionAmountCents } from './billing-quantities';
import { readBillingReview } from './billing-reads';
import {
  billingReviewHref,
  saveBillingStepSchema,
  type BillingPrice,
  type BillingReview,
  type BillingSource,
  type BillingStep,
  type SaveBillingStepInput,
} from './billing-types';

// „Abrechnungsschritt speichern“ (save_billing_step in
// supabase/migrations/20270801120000_review_billable_work_per_billing_step.sql).
// The action resolves the caller's organization and manager role, reads the
// work's sources again, and computes each position's amount and kept cost by
// E1's line rule: an order line at its own price, material at the price the
// office confirmed and its newest use's cost, a correction at the frozen
// price and cost of the position it hands back. The one database call checks
// the actor, the sources and what remains under the organization's lock.

const savedSchema = z.object({ stepId: uuidSchema, number: z.number().int().positive() });

const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'work_not_found',
    'work_without_order',
    'billing_changed',
    'step_not_found',
    'source_not_found',
    'quantity_exceeds_remaining',
  ]),
);

type Input = z.output<typeof saveBillingStepSchema>;
type CostBasis = { amountCents: number; priceQuantity: PriceQuantity } | null;
type Failure = { success: false; error: string };

type Amounts = { amountCents: number; costCents: number | null };

/** One position as save_billing_step takes it, with its frozen price, amounts and cost basis. */
function stepPosition(
  base: { sourceKind: string; sourceId: string; quantity: string; decision: string; reason: string | null },
  price: BillingPrice,
  amounts: Amounts,
  cost: CostBasis,
  unitLabel: string,
) {
  return {
    ...base,
    unitPriceCents: price.unitPriceCents,
    priceQuantity: price.priceQuantity,
    taxRateBasisPoints: price.taxRateBasisPoints,
    ...amounts,
    costAmountCents: cost?.amountCents ?? null,
    costPriceQuantity: cost?.priceQuantity ?? null,
    unitLabel,
  };
}

/** The amount and cost of `thousandths` by E1's line rule. */
function amountsOf(thousandths: number, price: BillingPrice, cost: CostBasis): Amounts {
  return {
    amountCents: positionAmountCents(thousandths, {
      amountCents: price.unitPriceCents,
      priceQuantity: price.priceQuantity,
    }),
    costCents: cost && positionAmountCents(thousandths, cost),
  };
}

/** A new step's positions from the work's sources: an order line at its own price, material at the confirmed one. */
function newStepPositions(review: BillingReview, input: Input) {
  const sources = new Map<string, BillingSource>(
    [...review.orders.flatMap((order) => order.sources), ...review.material].map((source) => [
      `${source.kind}:${source.id}`,
      source,
    ]),
  );
  const positions = [];
  for (const position of input.positions) {
    const source = sources.get(`${position.sourceKind}:${position.sourceId}`);
    const thousandths = parseQuantityInput(position.quantity);
    if (!source || thousandths === null) return null;
    const price =
      source.kind === 'auftragsumfang' && source.price
        ? source.price
        : {
            unitPriceCents: position.unitPriceCents,
            priceQuantity: position.priceQuantity,
            taxRateBasisPoints: source.taxRateBasisPoints,
          };
    const { sourceKind, sourceId, quantity, decision, reason } = position;
    positions.push(
      stepPosition(
        { sourceKind, sourceId, quantity, decision, reason: decision === 'excluded' ? reason : null },
        price,
        amountsOf(thousandths, price, source.cost),
        source.cost,
        source.unitLabel,
      ),
    );
  }
  return positions;
}

/**
 * A correction's positions: each hands back part of a position of the step it
 * names, at that position's frozen price, VAT rate and cost, also when its
 * material has moved to other work since. Its amounts are what the position
 * then holds, valued once by the line rule, less what it held: a return of
 * everything in parts leaves amount and cost at 0.
 */
function correctionPositions(
  steps: readonly BillingStep[],
  step: BillingStep,
  handBack: { positionId: string; quantity: string }[],
) {
  const positions = [];
  for (const part of handBack) {
    const original = step.positions.find((position) => position.id === part.positionId);
    const thousandths = parseQuantityInput(part.quantity);
    if (!original || thousandths === null) return null;
    const price = {
      unitPriceCents: original.unitPriceCents,
      priceQuantity: original.priceQuantity,
      taxRateBasisPoints: original.taxRateBasisPoints,
    };
    const held = heldBalance(steps, step, original);
    const after = amountsOf(held.thousandths + thousandths, price, original.costBasis);
    positions.push(
      stepPosition(
        {
          sourceKind: original.sourceKind,
          sourceId: original.sourceId,
          quantity: part.quantity,
          decision: original.decision,
          reason: original.exclusionReason,
        },
        price,
        {
          amountCents: after.amountCents - held.amountCents,
          costCents: after.costCents === null ? null : after.costCents - (held.costCents ?? 0),
        },
        original.costBasis,
        original.unitLabel,
      ),
    );
  }
  return positions;
}

type StepPositions = NonNullable<ReturnType<typeof newStepPositions>>;

function positionsOf(review: BillingReview, input: Input): StepPositions | Failure {
  if (!input.correction)
    return newStepPositions(review, input) ?? { success: false, error: 'source_not_found' };
  const step = review.steps.find((candidate) => candidate.id === input.correction?.stepId);
  if (!step) return { success: false, error: 'step_not_found' };
  return (
    correctionPositions(review.steps, step, input.correction.handBack) ?? {
      success: false,
      error: 'source_not_found',
    }
  );
}

/** Freezes one billing step of a job or project with an order: new decisions, or a correction of a step. */
export async function saveBillingStep(
  rawInput: SaveBillingStepInput,
): Promise<ActionResult<{ stepId: string; number: number }>> {
  const parsed = saveBillingStepSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  // A step holds new decisions or a correction, never both; an excluded position names its reason.
  if (
    (input.correction ? input.positions.length > 0 : input.positions.length === 0) ||
    input.positions.some((position) => (position.decision === 'excluded') !== Boolean(position.reason))
  ) {
    return { success: false, error: 'invalid_input' };
  }
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
    const read = await readBillingReview(input.work);
    if (!read.success) return read;
    const positions = positionsOf(read.review, input);
    if ('success' in positions) return positions;
    const { data, error } = await createSupabaseAdminClient().rpc(
      'save_billing_step',
      rpcArgs('save_billing_step', {
        p_actor_id: caller.context.userId,
        p_organization_id: caller.context.orgId,
        p_kind: input.work.targetType,
        p_work_id: input.work.targetId,
        p_expected_steps: input.expectedSteps,
        p_attempt_key: input.attemptKey,
        p_corrects_step_id: input.correction?.stepId ?? null,
        p_positions: positions,
      }),
    );
    const saved = savedSchema.safeParse(data);
    if (error || !saved.success)
      return refusal(error, 'save_failed', 'saveBillingStep: save_billing_step failed');
    revalidatePath(billingReviewHref(input.work));
    return { success: true, ...saved.data };
  } catch (error) {
    logError('saveBillingStep: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
