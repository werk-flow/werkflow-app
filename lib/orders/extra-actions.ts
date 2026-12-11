'use server';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { toJson } from '@/lib/supabase/json';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { isConfirmedWriteRefusal, writeRefusalFor } from '@/lib/supabase/write-refusal';
import { revalidateWorkEvidenceViews } from '@/lib/work-artifacts/revalidate';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { chargingInputsSchema, resolveChargingPricing } from './charging-basis';
import {
  decideExtraSchema,
  extraPressSchema,
  type DecideExtraInput,
  type ExtraPressInput,
} from './extra-types';

// The office's steps on a Nachtrag: price, agree, release, dispute, decline
// (decide_order_extra in
// supabase/migrations/20271003120000_record_an_extra_as_a_nachtrag.sql), its
// Nachtragsangebot (create_extra_offer in
// 20271020130000_price_a_nachtrag_as_an_offer_and_add_its_change_to_the_order.sql),
// and its agreement „nach Aufwand“ (agree_order_extra_time_and_material in
// 20271020150000_agree_a_nachtrag_nach_aufwand.sql). The
// action resolves the caller's organization and manager role on the server
// and passes only those; the one database call checks the manager again under
// the Nachtrag's lock and writes its history entry.

const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'order_extra_not_found',
    'order_extra_changed',
    'order_extra_unchanged',
    'order_extra_attempt_conflict',
    'order_extra_withdrawn',
  ]),
);

const decidedSchema = z.object({ version: z.number().int().positive() });

/** Records one office step on a Nachtrag at the version the office saw. */
export async function decideOrderExtra(
  rawInput: DecideExtraInput,
): Promise<ActionResult<{ version: number }>> {
  const parsed = decideExtraSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
    const args = rpcArgs('decide_order_extra', {
      p_organization_id: caller.context.orgId,
      p_actor_id: caller.context.userId,
      p_extra_id: input.extraId,
      p_expected_version: input.expectedVersion,
      p_attempt_key: input.attemptKey,
      p_step: input.step,
      p_reason: 'reason' in input ? (input.reason ?? null) : null,
      p_amount_cents: 'amountCents' in input ? input.amountCents : null,
    });
    const { data, error } = await createSupabaseAdminClient().rpc('decide_order_extra', args);
    const answer = decidedSchema.safeParse(data);
    if (error || !answer.success) {
      return refusal(error, 'save_failed', 'decideOrderExtra: decide_order_extra failed');
    }
    revalidateWorkEvidenceViews();
    return { success: true, version: answer.data.version };
  } catch (error) {
    logError('decideOrderExtra: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

const offerRefusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'order_extra_not_found',
    'order_extra_changed',
    'order_extra_withdrawn',
    'order_extra_declined',
    'extra_offer_open',
    'extra_offer_accepted',
    'order_not_found',
    'client_required',
    'client_archived',
    'extra_rates_agreed',
  ]),
);

/**
 * Writes the Nachtragsangebot of a Nachtrag at the version the office saw: a
 * draft offer for the work's customer and work, which the office then prices
 * in the offer editor.
 */
export async function createExtraOffer(
  rawInput: ExtraPressInput,
): Promise<ActionResult<{ offerId: string }>> {
  const parsed = extraPressSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
    const args = rpcArgs('create_extra_offer', {
      p_actor_id: caller.context.userId,
      p_organization_id: caller.context.orgId,
      p_extra_id: input.extraId,
      p_expected_version: input.expectedVersion,
      p_attempt_key: input.attemptKey,
    });
    const { data, error } = await createSupabaseAdminClient().rpc('create_extra_offer', args);
    const answer = uuidSchema.safeParse(data);
    if (error || !answer.success) {
      // Only a refusal rolled back; after a lost answer the offer may exist, and the same key reopens it.
      return isConfirmedWriteRefusal(error)
        ? offerRefusal(error, 'save_failed', 'createExtraOffer: create_extra_offer failed')
        : { success: false, error: 'save_outcome_unknown' };
    }
    // Back on the work's page shows the Nachtragsangebot beside its Nachtrag.
    revalidateWorkEvidenceViews();
    return { success: true, offerId: answer.data };
  } catch (error) {
    logError('createExtraOffer: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

const ratesRefusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'order_extra_not_found',
    'order_extra_changed',
    'order_extra_unchanged',
    'order_extra_attempt_conflict',
    'order_extra_withdrawn',
    'order_extra_declined',
    'extra_offer_open',
    'extra_offer_accepted',
    'order_not_found',
    'prices_changed',
  ]),
);

/**
 * „Nach Aufwand vereinbaren“ at the version the office saw: the rates of the
 * order's Auftraggeber today, resolved here by K13's rule
 * (resolveChargingPricing), which the one write call checks against the day's
 * inputs under the Nachtrag's lock and freezes, unless the reported revision
 * froze its rates already.
 */
export async function agreeOrderExtraTimeAndMaterial(
  rawInput: ExtraPressInput,
): Promise<ActionResult<{ version: number }>> {
  const parsed = extraPressSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
    const admin = createSupabaseAdminClient();
    const inputs = await admin.rpc('get_order_extra_rate_inputs', {
      p_organization_id: caller.context.orgId,
      p_extra_id: input.extraId,
    });
    if (inputs.error) {
      return ratesRefusal(inputs.error, 'save_failed', 'agreeOrderExtraTimeAndMaterial: rate inputs failed');
    }
    // Without inputs (no such Nachtrag, or no order any more) the write still answers a replay or takes
    // rates its revision froze before; otherwise it refuses with the reason.
    const day = inputs.data === null ? null : chargingInputsSchema.safeParse(inputs.data);
    if (day && !day.success) {
      logError('agreeOrderExtraTimeAndMaterial: malformed rate inputs', day.error);
      return { success: false, error: 'save_failed' };
    }
    const args = rpcArgs('agree_order_extra_time_and_material', {
      p_organization_id: caller.context.orgId,
      p_actor_id: caller.context.userId,
      p_extra_id: input.extraId,
      p_expected_version: input.expectedVersion,
      p_attempt_key: input.attemptKey,
      p_pricing: day ? toJson(resolveChargingPricing(day.data)) : null,
    });
    const { data, error } = await admin.rpc('agree_order_extra_time_and_material', args);
    const answer = decidedSchema.safeParse(data);
    if (error || !answer.success) {
      return ratesRefusal(error, 'save_failed', 'agreeOrderExtraTimeAndMaterial: agreement failed');
    }
    revalidateWorkEvidenceViews();
    return { success: true, version: answer.data.version };
  } catch (error) {
    logError('agreeOrderExtraTimeAndMaterial: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
