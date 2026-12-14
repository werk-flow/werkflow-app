'use server';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { z } from '@/lib/zod';
import {
  deleteInvoiceNumberSeriesSchema,
  saveInvoiceNumberSeriesSchema,
  saveInvoiceSettingsSchema,
  setInvoiceKindSeriesSchema,
  type DeleteInvoiceNumberSeriesInput,
  type SaveInvoiceNumberSeriesInput,
  type SaveInvoiceSettingsInput,
  type SetInvoiceKindSeriesInput,
} from './settings';
import { canAdminister } from '@/lib/org/can-administer';

const SETTINGS_PATH = '/einstellungen/rechnungen';

// The refusals the settings, series and kind functions raise under the organization's lock.
const refusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'stale_version',
    'invoice_year_changed',
    'invoice_series_not_found',
    'invoice_series_name_taken',
    'invoice_series_prefix_taken',
    'invoice_series_in_use',
    'invoice_series_inactive',
    'invoice_numbers_fixed',
  ]),
);
const savedSeriesSchema = z.object({ id: z.string(), version: z.number().int() });

/** The Admin of the organization the form was loaded for, or why not. */
async function resolveSettingsAdmin(organizationId: string) {
  const caller = await resolveActionContext();
  if (!caller.success) return caller;
  if (caller.context.orgId !== organizationId) {
    return { success: false as const, error: 'organization_changed' };
  }
  if (!canAdminister(caller.context.role)) return { success: false as const, error: 'not_authorized' };
  return caller;
}

/** Saves the default Zahlungsziel and Skonto of a new draft, Admin only. */
export async function saveInvoiceSettings(
  rawInput: SaveInvoiceSettingsInput,
): Promise<ActionResult<{ version: number }>> {
  const parsed = saveInvoiceSettingsSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveSettingsAdmin(parsed.data.organizationId);
    if (!caller.success) return caller;
    const { data, error } = await createSupabaseAdminClient().rpc('save_invoice_settings', {
      p_actor_id: caller.context.userId,
      p_organization_id: caller.context.orgId,
      p_expected_version: parsed.data.expectedVersion,
      p_settings: parsed.data.settings,
    });
    if (error || data === null) {
      return refusal(error, 'save_failed', 'saveInvoiceSettings: save_invoice_settings failed');
    }
    revalidatePath(SETTINGS_PATH);
    return { success: true, version: data };
  } catch (error) {
    logError('saveInvoiceSettings: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * Adds a number series or saves one from the version the form was filled
 * from, Admin only. A series with an issued invoice keeps its format and
 * number: only its name and whether it is active change.
 */
export async function saveInvoiceNumberSeries(
  rawInput: SaveInvoiceNumberSeriesInput,
): Promise<ActionResult<{ id: string; version: number }>> {
  const parsed = saveInvoiceNumberSeriesSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveSettingsAdmin(parsed.data.organizationId);
    if (!caller.success) return caller;
    const { series, values } = parsed.data;
    const { data, error } = await createSupabaseAdminClient().rpc(
      'save_invoice_number_series',
      rpcArgs('save_invoice_number_series', {
        p_actor_id: caller.context.userId,
        p_organization_id: caller.context.orgId,
        p_series_id: series?.id ?? null,
        p_expected_version: series?.expectedVersion ?? null,
        p_series: values,
      }),
    );
    const saved = savedSeriesSchema.safeParse(data);
    if (error || !saved.success) {
      return refusal(error, 'save_failed', 'saveInvoiceNumberSeries: save_invoice_number_series failed');
    }
    revalidatePath(SETTINGS_PATH);
    return { success: true, ...saved.data };
  } catch (error) {
    logError('saveInvoiceNumberSeries: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** Removes a series no invoice took a number from and no kind uses, Admin only. */
export async function deleteInvoiceNumberSeries(
  rawInput: DeleteInvoiceNumberSeriesInput,
): Promise<ActionResult> {
  const parsed = deleteInvoiceNumberSeriesSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveSettingsAdmin(parsed.data.organizationId);
    if (!caller.success) return caller;
    const { error } = await createSupabaseAdminClient().rpc('delete_invoice_number_series', {
      p_actor_id: caller.context.userId,
      p_organization_id: caller.context.orgId,
      p_series_id: parsed.data.seriesId,
      p_expected_version: parsed.data.expectedVersion,
    });
    if (error) {
      return refusal(
        error,
        'delete_failed',
        'deleteInvoiceNumberSeries: delete_invoice_number_series failed',
      );
    }
    revalidatePath(SETTINGS_PATH);
    return { success: true };
  } catch (error) {
    logError('deleteInvoiceNumberSeries: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/** Sets the series each invoice kind issues from, all at once, Admin only. */
export async function setInvoiceKindSeries(rawInput: SetInvoiceKindSeriesInput): Promise<ActionResult> {
  const parsed = setInvoiceKindSeriesSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  try {
    const caller = await resolveSettingsAdmin(parsed.data.organizationId);
    if (!caller.success) return caller;
    const { error } = await createSupabaseAdminClient().rpc('set_invoice_kind_series', {
      p_actor_id: caller.context.userId,
      p_organization_id: caller.context.orgId,
      p_kinds: parsed.data.kinds,
    });
    if (error) return refusal(error, 'save_failed', 'setInvoiceKindSeries: set_invoice_kind_series failed');
    revalidatePath(SETTINGS_PATH);
    return { success: true };
  } catch (error) {
    logError('setInvoiceKindSeries: unexpected error', error);
    return { success: false, error: 'unexpected_error' };
  }
}
