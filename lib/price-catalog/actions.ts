'use server';

import { revalidatePath } from 'next/cache';

import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import {
  addLeistungPriceSchema,
  createLeistungSchema,
  recordCustomerConditionSchema,
  setLeistungArchivedSchema,
  updateLeistungSchema,
  type AddLeistungPriceInput,
  type CreateLeistungInput,
  type RecordCustomerConditionInput,
  type SetLeistungArchivedInput,
  type UpdateLeistungInput,
} from './action-schemas';
import type { ConditionChanged } from './customer-conditions';
import { readNewestConditionVersion } from './customer-prices';

// Admin and Büro keep the Leistungen. Every action resolves the caller's
// organization and manager role on the server and writes only inside it;
// the tables have no client grant (supabase/migrations/20261201180000_keep_dated_leistung_prices.sql).
// A customer's conditions are kept the same way
// (20270601100000_price_new_offer_positions_by_customer_conditions.sql).

const LEISTUNGEN_PATH = '/angebote/leistungen';

// The refusals create_leistung and add_leistung_price raise.
const createRefusal = writeRefusalFor(new Set(['leistung_number_taken']));
const priceRefusal = writeRefusalFor(new Set(['leistung_not_found']));
// The refusals record_client_price_condition raises.
const conditionRefusal = writeRefusalFor(
  new Set(['client_not_found', 'client_archived', 'condition_changed', 'leistung_not_found']),
);
const conditionAnswerSchema = z.object({
  conditionId: uuidSchema,
  version: z.number().int().positive(),
  clientId: uuidSchema,
  updatedAt: z.string(),
});

/** The refusal of a save against an older version, with the newest one's number of the caller's organization. */
async function conditionChanged(
  orgId: string,
  clientId: string,
): Promise<ConditionChanged | ActionFailure<'load_failed'>> {
  try {
    return {
      success: false,
      error: 'condition_changed',
      currentVersion: await readNewestConditionVersion(orgId, clientId),
    };
  } catch (error) {
    // Without the number the next save would send the old one again: the office retries instead.
    logError('recordCustomerCondition: newest version read failed', error);
    return { success: false, error: 'load_failed' };
  }
}

/** The caller in the active organization, refused unless Admin or Büro. */
async function resolveManager() {
  const caller = await resolveActionContext();
  if (!caller.success) return caller;
  if (!caller.context.isManagerOrAbove) return { success: false as const, error: 'not_authorized' as const };
  return caller;
}

/** Creates a Leistung with its first price in one database call. */
export async function createLeistung(
  rawInput: CreateLeistungInput,
): Promise<ActionResult<{ leistungId: string }>> {
  const parsed = createLeistungSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManager();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.rpc(
      'create_leistung',
      rpcArgs('create_leistung', {
        p_organization_id: orgId,
        p_actor_id: userId,
        p_leistung_number: input.leistungNumber,
        p_name: input.name,
        p_description: input.description,
        p_kind: input.kind,
        p_unit: input.unit,
        p_tax_rate_basis_points: input.taxRateBasisPoints,
        p_valid_from: input.validFrom,
        p_sale_price_cents: input.salePriceCents,
        p_cost_rate_cents: input.costRateCents,
      }),
    );
    if (error || !data) return createRefusal(error, 'save_failed', 'createLeistung: create_leistung failed');
    revalidatePath(LEISTUNGEN_PATH);
    return { success: true, leistungId: data };
  } catch (error) {
    logError('createLeistung: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** Changes number, name, description, kind and tax rate of an active Leistung; its unit and prices stay. */
// separate-writes: one-write-retried — The first update matched no row and wrote nothing. The second attempt compares the edits with the new row.
export async function updateLeistung(
  rawInput: UpdateLeistungInput,
): Promise<ActionResult<{ leistungId: string; updatedAt: string }>> {
  const parsed = updateLeistungSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManager();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    const admin = createSupabaseAdminClient();
    const fields = [
      ['leistung_number', input.leistungNumber],
      ['name', input.name],
      ['description', input.description],
      ['kind', input.kind],
      ['tax_rate_basis_points', input.taxRateBasisPoints],
    ] as const;
    const changes = fields.flatMap(([column, change]) =>
      change && change.value !== change._expected ? [{ column, ...change }] : [],
    );
    // Compare text here: a full description is too long for a PostgREST filter URL.
    // If a write changed the stamp after the read, compare again once against the new row.
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data: current, error: readError } = await admin
        .from('leistungen')
        .select('id, updated_at, leistung_number, name, description, kind, tax_rate_basis_points')
        .eq('organization_id', orgId)
        .eq('id', input.leistungId)
        .is('archived_at', null)
        .maybeSingle();
      if (readError) {
        logError('updateLeistung: read failed', readError);
        return { success: false, error: 'save_failed' };
      }
      if (!current) return { success: false, error: 'leistung_not_found' };

      const pending = changes.filter(({ column, value }) => current[column] !== value);
      if (pending.length === 0) {
        revalidatePath(LEISTUNGEN_PATH);
        return { success: true, leistungId: current.id, updatedAt: current.updated_at };
      }
      if (pending.some(({ column, _expected }) => current[column] !== _expected))
        return { success: false, error: 'leistung_changed' };

      const { data, error } = await admin
        .from('leistungen')
        .update({
          ...Object.fromEntries(pending.map(({ column, value }) => [column, value])),
          updated_by: userId,
        })
        .eq('organization_id', orgId)
        .eq('id', input.leistungId)
        .is('archived_at', null)
        .eq('updated_at', current.updated_at)
        .select('id, updated_at');
      if (error?.code === '23505') return { success: false, error: 'leistung_number_taken' };
      if (error) {
        logError('updateLeistung: update failed', error);
        return { success: false, error: 'save_failed' };
      }
      const [updated] = data;
      if (updated) {
        revalidatePath(LEISTUNGEN_PATH);
        return { success: true, leistungId: updated.id, updatedAt: updated.updated_at };
      }
    }
    return { success: false, error: 'leistung_changed' };
  } catch (error) {
    logError('updateLeistung: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * Records a price from its first day on. Earlier versions stay as they are; a
 * second price for the same first day replaces the first one for every later
 * read and keeps it as history.
 */
export async function addLeistungPrice(rawInput: AddLeistungPriceInput): Promise<ActionResult> {
  const parsed = addLeistungPriceSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManager();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    // The function locks the Leistung, so an archive in between waits or wins before the insert.
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.rpc(
      'add_leistung_price',
      rpcArgs('add_leistung_price', {
        p_organization_id: orgId,
        p_actor_id: userId,
        p_leistung_id: input.leistungId,
        p_valid_from: input.validFrom,
        p_sale_price_cents: input.salePriceCents,
        p_cost_rate_cents: input.costRateCents,
      }),
    );
    if (error || !data)
      return priceRefusal(error, 'save_failed', 'addLeistungPrice: add_leistung_price failed');
    revalidatePath(LEISTUNGEN_PATH);
    return { success: true };
  } catch (error) {
    logError('addLeistungPrice: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** Archives or restores a Leistung. A repeat of the recorded state succeeds. */
export async function setLeistungArchived(
  rawInput: SetLeistungArchivedInput,
): Promise<ActionResult<{ leistungId: string; updatedAt: string | null }>> {
  const parsed = setLeistungArchivedSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManager();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    const admin = createSupabaseAdminClient();
    const changed = admin
      .from('leistungen')
      .update({ archived_at: input.archived ? new Date().toISOString() : null, updated_by: userId })
      .eq('organization_id', orgId)
      .eq('id', input.leistungId);
    // Only a Leistung in the other state changes, so a repeat keeps the first archive time.
    const { data, error } = await (
      input.archived ? changed.is('archived_at', null) : changed.not('archived_at', 'is', null)
    ).select('id, updated_at');
    if (error) {
      logError('setLeistungArchived: update failed', error);
      return { success: false, error: 'save_failed' };
    }
    if (data.length === 0) {
      const existing = await admin
        .from('leistungen')
        .select('id')
        .eq('organization_id', orgId)
        .eq('id', input.leistungId)
        .maybeSingle();
      if (existing.error) {
        logError('setLeistungArchived: leistung read failed', existing.error);
        return { success: false, error: 'load_failed' };
      }
      if (!existing.data) return { success: false, error: 'leistung_not_found' };
      // Another session already made the change: this caller's view still needs the new state.
      revalidatePath(LEISTUNGEN_PATH);
      return { success: true, leistungId: input.leistungId, updatedAt: null };
    }
    revalidatePath(LEISTUNGEN_PATH);
    return { success: true, leistungId: input.leistungId, updatedAt: data[0]?.updated_at ?? null };
  } catch (error) {
    logError('setLeistungArchived: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * Records a new version of a customer's conditions, with its own Leistung
 * prices, in one database call. Earlier versions and every Position they
 * priced stay as they are. A newer version of another session refuses the
 * call with its number, read here, so the office's next save of the same
 * values records them after it.
 */
export async function recordCustomerCondition(
  rawInput: RecordCustomerConditionInput,
): Promise<ActionResult<{ version: number; clientId: string; updatedAt: string }> | ConditionChanged> {
  const parsed = recordCustomerConditionSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  try {
    const caller = await resolveManager();
    if (!caller.success) return caller;
    const { orgId, userId } = caller.context;
    const { data, error } = await createSupabaseAdminClient().rpc(
      'record_client_price_condition',
      rpcArgs('record_client_price_condition', {
        p_actor_id: userId,
        p_organization_id: orgId,
        p_client_id: input.clientId,
        p_expected_version: input.expectedVersion,
        p_attempt_key: input.attemptKey,
        p_valid_from: input.validFrom,
        p_material_discount_tenths: input.discountTenths.material,
        p_arbeit_discount_tenths: input.discountTenths.arbeit,
        p_anfahrt_discount_tenths: input.discountTenths.anfahrt,
        p_leistung_prices: input.leistungPrices,
      }),
    );
    const recorded = conditionAnswerSchema.safeParse(data);
    if (error || !recorded.success) {
      const refusal = conditionRefusal(
        error,
        'save_failed',
        'recordCustomerCondition: record_client_price_condition failed',
      );
      return refusal.error === 'condition_changed' ? conditionChanged(orgId, input.clientId) : refusal;
    }
    // The customer page renders the new version into this answer; another session hears it through Realtime.
    revalidatePath(`/kunden/${input.clientId}`);
    const { version, clientId, updatedAt } = recorded.data;
    // The customer row's stamp names the echo of this save, which the saving tab skips.
    return { success: true, version, clientId, updatedAt };
  } catch (error) {
    logError('recordCustomerCondition: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
