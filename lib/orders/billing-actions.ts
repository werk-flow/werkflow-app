'use server';

import { revalidatePath } from 'next/cache';

import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import { resolveActionContext, type ActionContext } from '@/lib/org/action-context';
import { workLeadTargetSchema } from '@/lib/projects/work-lead-types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { heldBalance, remainingStepPositions, timePositionAmountCents } from './billing-form';
import { parseQuantityInput, positionAmountCents, quantityText } from './billing-quantities';
import { readBillingReview } from './billing-reads';
import {
  billingReviewHref,
  hasFixedPrice,
  isTimeKind,
  reviewSources,
  saveBillingStepSchema,
  type BillingPrice,
  type BillingReview,
  type BillingSource,
  type BillingStep,
  type BillingWork,
  type SaveBillingStepInput,
} from './billing-types';

// „Abrechnungsschritt speichern“ (save_billing_step in
// supabase/migrations/20271001090000_review_billable_work_per_billing_step.sql).
// The action resolves the caller's organization and manager role, reads the
// work's sources again, and computes each position's amount by E1's line
// rule: an order or released change line at its own price, material, time
// and travel at the price the office confirmed, a correction at the frozen
// price of the position
// it hands back, naming that position's frozen cost basis. Only a new material
// position needs today's article prices, and only a new time or travel
// position the approved time: it carries the approved hours of its source and
// the organization's time revision as this action read them, never the
// client's. The one database call checks the actor, the sources and what
// remains under the organization's lock, refuses hours that changed since the
// read, and under the same lock keeps a new position's cost basis: a material
// line's newest use's, a time rate's Leistung's. No cost amount is stored: the
// reads value it (`positionCostsCents`). Work without an order steps on its
// newest Abrechnungsgrundlage version: a Festpreis part is one Pauschale at
// the amount the office named, which the database holds to what remains.
// Migrations 20271001090000, 20271001190000 and 20271105120000.

const savedSchema = z.object({
  stepId: uuidSchema,
  number: z.number().int().positive(),
  signalId: uuidSchema.optional(),
  updatedAt: z.string().optional(),
});

/**
 * A saved step. A new step returns its organization's billing review signal
 * and its transaction stamp, so the saving tab knows the Realtime echo of its
 * own write; a replayed step returns neither.
 */
type SavedStep = {
  stepId: string;
  number: number;
  signalId?: string | undefined;
  updatedAt?: string | undefined;
};

const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'work_not_found',
    'work_without_order',
    'basis_changed',
    'billing_changed',
    'time_changed',
    'step_not_found',
    'step_is_correction',
    'source_not_found',
    'quantity_exceeds_remaining',
  ]),
);

type Input = z.output<typeof saveBillingStepSchema>;

type PositionBase = {
  sourceKind: string;
  sourceId: string;
  quantity: string;
  decision: string;
  reason: string | null;
};

/** One position as save_billing_step takes it, with its frozen price and amount. */
function stepPosition(base: PositionBase, price: BillingPrice, amountCents: number, unitLabel: string) {
  return {
    ...base,
    unitPriceCents: price.unitPriceCents,
    priceQuantity: price.priceQuantity,
    taxRateBasisPoints: price.taxRateBasisPoints,
    amountCents,
    unitLabel,
  };
}

/** The amount of `thousandths` at a sale price by E1's line rule. */
function saleAmountCents(thousandths: number, price: BillingPrice): number {
  return positionAmountCents(thousandths, {
    amountCents: price.unitPriceCents,
    priceQuantity: price.priceQuantity,
  });
}

/**
 * A new step's positions from the work's sources: an order or change line at
 * its own price, material, time and travel at the confirmed one. Time and travel also
 * carry their name, their approved hours and the Leistung of their rate.
 */
function newStepPositions(review: BillingReview, input: Input) {
  const sources = new Map<string, BillingSource>(
    reviewSources(review).map((source) => [`${source.kind}:${source.id}`, source]),
  );
  const positions = [];
  for (const position of input.positions) {
    if (position.sourceKind === 'festpreis') {
      // A part of the work's Festpreis: one Pauschale at the amount the office named.
      const { festpreis } = review;
      if (!festpreis || festpreis.id !== position.sourceId || position.quantity !== '1') return null;
      const price: BillingPrice = {
        unitPriceCents: position.unitPriceCents,
        priceQuantity: 1,
        taxRateBasisPoints: festpreis.taxRateBasisPoints,
      };
      const { sourceKind, sourceId, quantity, decision, reason } = position;
      positions.push(
        stepPosition(
          { sourceKind, sourceId, quantity, decision, reason: decision === 'excluded' ? reason : null },
          price,
          saleAmountCents(1000, price),
          festpreis.unitLabel,
        ),
      );
      continue;
    }
    const source = sources.get(`${position.sourceKind}:${position.sourceId}`);
    const thousandths = parseQuantityInput(position.quantity);
    if (!source || thousandths === null) return null;
    const price =
      hasFixedPrice(source.kind) && source.price
        ? source.price
        : {
            unitPriceCents: position.unitPriceCents,
            priceQuantity: position.priceQuantity,
            taxRateBasisPoints: source.taxRateBasisPoints,
          };
    const { sourceKind, sourceId, quantity, decision, reason } = position;
    positions.push({
      ...stepPosition(
        { sourceKind, sourceId, quantity, decision, reason: decision === 'excluded' ? reason : null },
        price,
        isTimeKind(source.kind)
          ? timePositionAmountCents(review.steps, position, thousandths, price)
          : saleAmountCents(thousandths, price),
        source.unitLabel,
      ),
      ...(isTimeKind(source.kind)
        ? {
            name: source.name,
            available: quantityText(source.available),
            rateLeistungId: source.rateLeistungId,
          }
        : {}),
    });
  }
  // On work without an order, each position names the Abrechnungsgrundlage version the office reviewed.
  const basisVersion = input.expectedBasisVersion;
  return basisVersion === null ? positions : positions.map((position) => ({ ...position, basisVersion }));
}

/**
 * A correction's positions: each hands back part of a position of the step it
 * names, at that position's frozen price, VAT rate and cost basis, also when
 * its material or time has moved to other work since. Its amount is what the position
 * then holds, valued once by the line rule, less what it held: a return of
 * everything in parts leaves the amount at 0.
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
    positions.push({
      ...stepPosition(
        {
          sourceKind: original.sourceKind,
          sourceId: original.sourceId,
          quantity: part.quantity,
          decision: original.decision,
          reason: original.exclusionReason,
        },
        price,
        // Time keeps one balance per price across steps, credits and corrections alike.
        isTimeKind(original.sourceKind)
          ? timePositionAmountCents(steps, original, thousandths, price)
          : saleAmountCents(held.thousandths + thousandths, price) - held.amountCents,
        original.unitLabel,
      ),
      costAmountCents: original.costBasis?.amountCents ?? null,
      costPriceQuantity: original.costBasis?.priceQuantity ?? null,
      // Time hands back under the name it was handed on with.
      ...(isTimeKind(original.sourceKind) ? { name: original.name } : {}),
    });
  }
  return positions;
}

type StepPositions =
  | NonNullable<ReturnType<typeof newStepPositions>>
  | NonNullable<ReturnType<typeof correctionPositions>>;

function positionsOf(review: BillingReview, input: Input): StepPositions | ActionFailure {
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

/**
 * The one database call of a step: its positions as `review` read the work,
 * at the time revision it read when the step bills time.
 */
async function freezeStep(
  context: ActionContext,
  input: Input,
  review: BillingReview,
): Promise<ActionResult<SavedStep>> {
  const positions = positionsOf(review, input);
  let result: ActionResult<SavedStep>;
  // A press retried after a lost answer may name a source the review no longer lists, such as a
  // Nachtrag disputed since: the step it saved answers it.
  if ('success' in positions) {
    result = (await stepOfAttempt(context, input.work, input.attemptKey)) ?? positions;
  } else {
    const withTime = input.positions.some((position) => isTimeKind(position.sourceKind));
    const { data, error } = await createSupabaseAdminClient().rpc(
      'save_billing_step',
      rpcArgs('save_billing_step', {
        p_actor_id: context.userId,
        p_organization_id: context.orgId,
        p_kind: input.work.targetType,
        p_work_id: input.work.targetId,
        p_expected_steps: input.expectedSteps,
        p_attempt_key: input.attemptKey,
        p_corrects_step_id: input.correction?.stepId ?? null,
        p_positions: positions,
        ...(withTime ? { p_time_revision: review.timeRevision } : {}),
      }),
    );
    const saved = savedSchema.safeParse(data);
    if (error || !saved.success)
      return refusal(error, 'save_failed', 'saveBillingStep: save_billing_step failed');
    result = { success: true, ...saved.data };
  }
  if (result.success) revalidatePath(billingReviewHref(input.work));
  return result;
}

/**
 * Freezes one billing step of a job or project with an order or an
 * Abrechnungsgrundlage: new decisions, or a correction of a step.
 */
export async function saveBillingStep(rawInput: SaveBillingStepInput): Promise<ActionResult<SavedStep>> {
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
    // A press retried after a lost answer gets its step, also once its sources changed since, and the
    // page reads it again, as after the first answer.
    const earlier = await stepOfAttempt(caller.context, input.work, input.attemptKey);
    if (earlier) {
      if (earlier.success) revalidatePath(billingReviewHref(input.work));
      return earlier;
    }
    const read = await readBillingReview(input.work, {
      material: input.positions.some((position) => position.sourceKind === 'material'),
      time: input.positions.some((position) => isTimeKind(position.sourceKind)),
    });
    if (!read.success) return read;
    return await freezeStep(caller.context, input, read.review);
  } catch (error) {
    logError('saveBillingStep: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

const remainingStepSchema = z.object({
  work: workLeadTargetSchema,
  /** One key per press: a retried press answers with the first step. */
  attemptKey: uuidSchema,
});

/** The step the caller's press saved on the work; null for none. */
async function stepOfAttempt(
  context: ActionContext,
  work: BillingWork,
  attemptKey: string,
): Promise<ActionResult<SavedStep> | null> {
  const { data, error } = await loggedRead(
    'billing step of an attempt: billing_steps read failed',
    createSupabaseAdminClient()
      .from('billing_steps')
      .select('id, number, job_id, project_id')
      .eq('organization_id', context.orgId)
      .eq('created_by', context.userId)
      .eq('attempt_key', attemptKey)
      .maybeSingle(),
  );
  if (error) return { success: false, error: 'load_failed' };
  if (!data) return null;
  const savedOn = work.targetType === 'job' ? data.job_id : data.project_id;
  return savedOn === work.targetId
    ? { success: true, stepId: data.id, number: data.number }
    : { success: false, error: 'invalid_input' };
}

/**
 * „Alles Offene abrechnen“ on a job or project with an order or an
 * Abrechnungsgrundlage: one billing step
 * of everything that remains, as the review page prefills it, through the same
 * save. The press then asks E2c's createInvoiceDraftFromStep for the step's
 * draft, a second call, so a failed draft leaves the step. Admin and Büro only.
 */
export async function saveRemainingBillingStep(
  rawInput: z.input<typeof remainingStepSchema>,
): Promise<ActionResult<SavedStep & Pick<BillingReview, 'omittedTime'>>> {
  const parsed = remainingStepSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { work, attemptKey } = parsed.data;
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
    // A recovered step predates this review, so it cannot use its omission counts.
    const recover = async () => {
      const saved = await stepOfAttempt(caller.context, work, attemptKey);
      return saved?.success ? { ...saved, omittedTime: null } : saved;
    };
    const earlier = await recover();
    if (earlier) return earlier;
    const read = await readBillingReview(work);
    if (!read.success) return read;
    const { chargingBasis, festpreis, steps } = read.review;
    const remaining = remainingStepPositions(reviewSources(read.review), festpreis);
    if (remaining.ok && remaining.value.some((position) => position.decision === 'billable')) {
      const step = await freezeStep(
        caller.context,
        {
          work,
          expectedSteps: steps.length,
          expectedBasisVersion: chargingBasis?.version ?? null,
          attemptKey,
          positions: remaining.value,
          correction: null,
        },
        read.review,
      );
      return step.success ? { ...step, omittedTime: read.review.omittedTime } : step;
    }
    // A first press may have committed after the lookup and used up what remained.
    return (
      (await recover()) ?? {
        success: false,
        error: remaining.ok ? 'nothing_to_bill' : remaining.reason,
      }
    );
  } catch (error) {
    logError('saveRemainingBillingStep: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
