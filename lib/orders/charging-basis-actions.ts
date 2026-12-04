'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { toJson } from '@/lib/supabase/json';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import {
  chargingInputsSchema,
  recordChargingBasisSchema,
  resolveChargingPricing,
  type RecordChargingBasisInput,
} from './charging-basis';

// „Abrechnungsgrundlage erfassen“ and „ändern“
// (supabase/migrations/20271003125000_record_the_charging_basis_of_work_without_an_offer.sql,
// with the tiers of 20271020140000_record_skonto_tiers_with_the_charging_basis.sql).
// The action resolves the caller's organization and manager role on the
// server and passes only those. For „nach Aufwand“ it reads the day's inputs
// of the work and resolves the rates here; the one write call checks the
// actor again under the work's row lock, refuses inputs that are no longer
// the day's and records the version.

type RecordResult = ActionResult<{
  basisId: string;
  version: number;
  workId: string;
  /** The work's transaction stamp, so the recording tab knows the Realtime echo of its own write. */
  updatedAt: string;
}>;

const recordedSchema = z.object({
  basisId: uuidSchema,
  version: z.number().int().positive(),
  workId: uuidSchema,
  updatedAt: z.string(),
});

const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'work_not_found',
    'work_has_order',
    'basis_changed',
    'prices_changed',
    'invalid_input',
  ]),
);

/** Records the next version of a job's or project's charging basis. */
export async function recordWorkChargingBasis(rawInput: RecordChargingBasisInput): Promise<RecordResult> {
  const parsed = recordChargingBasisSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveActionContext();
    if (!caller.success) return caller;
    if (!caller.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
    const { orgId, userId } = caller.context;
    const admin = createSupabaseAdminClient();
    let pricing = null;
    if (input.basis.kind === 'nach_aufwand') {
      const inputs = await admin.rpc('get_work_charging_inputs', {
        p_organization_id: orgId,
        p_kind: input.target.targetType,
        p_work_id: input.target.targetId,
        p_on_date: input.orderedOn,
      });
      if (!inputs.error && inputs.data === null) return { success: false, error: 'work_not_found' };
      const day = chargingInputsSchema.safeParse(inputs.data);
      if (inputs.error || !day.success) {
        logError('recordWorkChargingBasis: get_work_charging_inputs failed', inputs.error);
        return { success: false, error: 'save_failed' };
      }
      pricing = resolveChargingPricing(day.data);
    }
    const { data, error } = await admin.rpc('record_work_charging_basis', {
      p_actor_id: userId,
      p_organization_id: orgId,
      p_work_kind: input.target.targetType,
      p_work_id: input.target.targetId,
      p_expected_version: input.expectedVersion,
      p_attempt_key: input.attemptKey,
      p_kind: input.basis.kind,
      p_ordered_by_name: input.orderedByName,
      p_ordered_on: input.orderedOn,
      p_order_channel: input.orderChannel,
      p_note: input.note,
      p_skonto_tiers: toJson(input.skontoTiers),
      ...(input.basis.kind === 'festpreis'
        ? { p_fixed_price_cents: input.basis.fixedPriceCents, p_fixed_price_text: input.basis.fixedPriceText }
        : {}),
      ...(pricing ? { p_pricing: toJson(pricing) } : {}),
      ...(input.expectedVersion > 0 ? { p_reason: input.reason } : {}),
    });
    const answer = recordedSchema.safeParse(data);
    if (error || !answer.success)
      return refusal(error, 'save_failed', 'recordWorkChargingBasis: record_work_charging_basis failed');
    // The work's page renders the new version into this answer; other sessions hear the touched work row.
    revalidatePath('/auftraege', 'layout');
    return { success: true, ...answer.data };
  } catch (error) {
    logError('recordWorkChargingBasis: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
