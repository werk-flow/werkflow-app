import 'server-only';

import { revalidatePath } from 'next/cache';

import type { ActionResult } from '@/lib/action-result';
import { loggedRead } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { getJobContext, getProjectContext } from './job-project-access';
import { toNumber } from './types';
import { cleanText, invalidateInventory, normalizeQuantity } from './write-support';

// The take, use and return of job material: one owner for the web's Server
// Actions (`takeJobMaterial`, `returnJobMaterial` in `./actions`,
// `recordJobMaterialUse` in `./material-use-actions`) and field sync's
// `material.booking` kind (`lib/field-sync/material-booking.ts`). Each core
// takes a caller whose organization and role the request established, checks
// the job or project, and books through the database function, which checks
// access, the line and the stock again under its locks. The operation id is the
// booking's retry key: a repeat answers the first booking.

/** Why a stock movement booked nothing. */
type MovementError =
  | 'return_exceeds_taken'
  | 'material_idempotency_conflict'
  | 'line_changed'
  | 'line_cancelled'
  | 'stock_reserved'
  | 'stock_would_go_negative'
  | 'item_unavailable'
  | 'location_unavailable'
  | 'not_authorized'
  | 'movement_failed';

/** Why a take, use or return booked nothing. */
export type JobMaterialBookingError =
  | MovementError
  | 'invalid_input'
  | 'quantity_required'
  | 'item_required'
  | 'item_not_found'
  | 'location_not_found'
  | 'job_not_found'
  | 'project_not_found'
  | 'line_not_found'
  | 'material_unit_changed'
  | 'use_exceeds_taken'
  | 'use_failed'
  | 'load_failed';

type AccessError = 'load_failed' | 'job_not_found' | 'project_not_found' | 'not_authorized';
const ACCESS_ERRORS: readonly AccessError[] = [
  'load_failed',
  'job_not_found',
  'project_not_found',
  'not_authorized',
];

/** A refusal of `getJobContext` or `getProjectContext`; an unknown code is a failed read. */
function accessError(code: string): AccessError {
  return ACCESS_ERRORS.find((known) => known === code) ?? 'load_failed';
}

/** The refusal behind a failed stock booking, by the message its database function raised. */
function movementError(label: string, error: { code?: string; message?: string }): MovementError {
  const message = error.message ?? '';
  if (message === 'return_exceeds_taken') return 'return_exceeds_taken';
  // An unplanned take claims its id (20271211120001): another take under it changed the claim.
  if (message === 'material_idempotency_conflict' || message === 'attempt_changed')
    return 'material_idempotency_conflict';
  if (message === 'material_line_item_changed') return 'line_changed';
  // The office removed the line after the dialog opened.
  if (message === 'material_line_cancelled') return 'line_cancelled';
  // A removal would leave less stock than planned lines hold there (migration 20271020100001).
  if (message === 'stock_reserved') return 'stock_reserved';
  logError(label, { code: error.code ?? 'unknown' });
  if (message.includes('inventory stock cannot go below zero')) return 'stock_would_go_negative';
  // The office archived the article or the Lager since.
  if (message === 'inventory item is not available for stock movement') return 'item_unavailable';
  if (message === 'inventory location is not available for stock movement') return 'location_unavailable';
  if (message.includes('not a member')) return 'not_authorized';
  return 'movement_failed';
}

/**
 * The failure code the web's actions answered before the field kind needed
 * finer ones: a removed line reads as missing, an archived article or Lager
 * as a failed booking.
 */
export function webMaterialError(code: JobMaterialBookingError): string {
  if (code === 'line_cancelled') return 'line_not_found';
  if (code === 'item_unavailable' || code === 'location_unavailable') return 'movement_failed';
  return code;
}

/** Books one stock movement for the caller's organization and records the caller as its actor. */
export async function recordMovement(
  admin: AdminClient,
  context: ActionContext,
  input: {
    itemId: string;
    locationId: string;
    movementType: string;
    quantityDelta: number;
    jobId?: string | null;
    projectId?: string | null;
    jobMaterialLineId?: string | null;
    reason?: string | null;
    operationId?: string;
  },
): Promise<ActionResult<{ quantityAfter: number }, MovementError>> {
  // The function returns the one movement it recorded, or the first booking's under a repeated id.
  const { data: movement, error } = await admin
    .rpc(
      'record_inventory_movement',
      rpcArgs('record_inventory_movement', {
        p_organization_id: context.orgId,
        p_actor_id: context.userId,
        p_item_id: input.itemId,
        p_location_id: input.locationId,
        p_movement_type: input.movementType,
        p_quantity_delta: input.quantityDelta,
        p_job_id: input.jobId ?? null,
        p_project_id: input.projectId ?? null,
        p_job_material_line_id: input.jobMaterialLineId ?? null,
        p_import_batch_id: null,
        p_reason: cleanText(input.reason),
        p_operation_id: input.operationId ?? null,
      }),
    )
    .single();
  if (error) return { success: false, error: movementError('Error recording inventory movement.', error) };
  return { success: true, quantityAfter: toNumber(movement.quantity_after) };
}

// The refusals of take_unplanned_inventory_material (20271211120001) passed on as they are.
const UNPLANNED_TAKE_REFUSALS = [
  'not_authorized',
  'invalid_input',
  'item_not_found',
  'location_not_found',
  'job_not_found',
  'project_not_found',
] as const;

/**
 * A take without a planned line: the unplanned line and the take commit
 * together, so a refused take leaves no empty line behind. `lineId` names the
 * new line when the device made its id; the database makes one otherwise.
 */
export async function takeUnplannedMaterial(
  admin: AdminClient,
  context: ActionContext,
  input: {
    jobId: string | null;
    projectId: string | null;
    itemId: string;
    locationId: string;
    quantity: number;
    reason: string | null | undefined;
    defaultReason: string;
    operationId: string;
    lineId: string | null;
  },
): Promise<ActionResult<{ quantityAfter: number }, JobMaterialBookingError>> {
  const { data, error } = await admin.rpc(
    'take_unplanned_inventory_material',
    rpcArgs('take_unplanned_inventory_material', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_job_id: input.jobId,
      p_project_id: input.projectId,
      p_item_id: input.itemId,
      p_location_id: input.locationId,
      p_quantity: input.quantity,
      p_reason: cleanText(input.reason) ?? input.defaultReason,
      p_notes: cleanText(input.reason),
      p_operation_id: input.operationId,
      // The web's take names no line and calls the function as it always has.
      ...(input.lineId === null ? {} : { p_line_id: input.lineId }),
    }),
  );
  if (error) {
    const refusal = UNPLANNED_TAKE_REFUSALS.find((code) => code === error.message);
    if (refusal) return { success: false, error: refusal };
    return {
      success: false,
      error: movementError('takeUnplannedMaterial: take_unplanned_inventory_material failed', error),
    };
  }
  return { success: true, quantityAfter: toNumber(data) };
}

function refreshMaterialViews(): void {
  invalidateInventory();
  revalidatePath('/auftraege', 'layout');
}

/** A take on a job: on an existing line, or of `itemId` onto a new unplanned line. */
export type JobMaterialTake = {
  operationId: string;
  jobId: string;
  locationId: string;
  quantity: number;
  reason: string | null | undefined;
  /** The line to book on; null takes `itemId` onto a new unplanned line. */
  lineId: string | null;
  itemId: string | null;
  /** The id of the new unplanned line when the device made it. */
  newLineId: string | null;
  /**
   * The article the caller saw on `lineId`. The movement refuses a line that
   * holds another article, under its line lock. Null only without a line.
   */
  expectedItemId: string | null;
};

/** Takes material from a Lager for a job the caller may act on. */
export async function takeJobMaterialAs(
  context: ActionContext,
  input: JobMaterialTake,
): Promise<ActionResult<{ quantityAfter: number }, JobMaterialBookingError>> {
  const quantity = normalizeQuantity(input.quantity);
  if (quantity <= 0) return { success: false, error: 'quantity_required' };

  const admin = createSupabaseAdminClient();
  const jobContext = await getJobContext(context, input.jobId);
  if (!jobContext.success) return { success: false, error: accessError(jobContext.error) };

  let result: ActionResult<{ quantityAfter: number }, JobMaterialBookingError>;
  if (input.lineId) {
    const { data: line, error: lineError } = await loggedRead(
      'takeJobMaterial: job_material_lines read failed',
      admin
        .from('job_material_lines')
        .select('*')
        .eq('id', input.lineId)
        .eq('organization_id', context.orgId)
        .eq('job_id', input.jobId)
        .maybeSingle(),
    );
    if (lineError) return { success: false, error: 'load_failed' };
    if (!line) return { success: false, error: 'line_not_found' };
    result = await recordMovement(admin, context, {
      itemId: input.expectedItemId ?? line.item_id,
      locationId: input.locationId,
      movementType: 'job_take',
      quantityDelta: -quantity,
      jobId: jobContext.job.id,
      projectId: jobContext.job.project_id,
      jobMaterialLineId: line.id,
      reason: input.reason || 'Für Auftrag entnommen',
      operationId: input.operationId,
    });
  } else {
    if (!input.itemId) return { success: false, error: 'item_required' };
    result = await takeUnplannedMaterial(admin, context, {
      jobId: jobContext.job.id,
      projectId: null,
      itemId: input.itemId,
      locationId: input.locationId,
      quantity,
      reason: input.reason,
      defaultReason: 'Für Auftrag entnommen',
      operationId: input.operationId,
      lineId: input.newLineId,
    });
  }
  if (!result.success) return result;

  refreshMaterialViews();
  return result;
}

/** Returns material of a job's or project's line to a Lager. */
export async function returnJobMaterialAs(
  context: ActionContext,
  input: {
    operationId: string;
    lineId: string;
    locationId: string;
    quantity: number;
    reason?: string | null | undefined;
    /**
     * The article the device saw; the movement refuses another under its line lock.
     * The web sends none: it offers a return only on a line that took something,
     * and such a line keeps its article.
     */
    expectedItemId?: string | null;
  },
): Promise<ActionResult<{ quantityAfter: number }, JobMaterialBookingError>> {
  const quantity = normalizeQuantity(input.quantity);
  if (quantity <= 0) return { success: false, error: 'quantity_required' };

  const admin = createSupabaseAdminClient();
  const { data: line, error: lineError } = await loggedRead(
    'returnJobMaterial: job_material_lines read failed',
    admin
      .from('job_material_lines')
      .select('*')
      .eq('id', input.lineId)
      .eq('organization_id', context.orgId)
      .maybeSingle(),
  );
  if (lineError) return { success: false, error: 'load_failed' };
  if (!line) return { success: false, error: 'line_not_found' };

  let jobId: string | null = null;
  let projectId: string | null = null;
  if (line.job_id) {
    const jobContext = await getJobContext(context, line.job_id);
    if (!jobContext.success) return { success: false, error: accessError(jobContext.error) };
    jobId = jobContext.job.id;
    projectId = jobContext.job.project_id;
  } else if (line.project_id) {
    const projectContext = await getProjectContext(admin, context, line.project_id);
    if (!projectContext.success) return { success: false, error: accessError(projectContext.error) };
    projectId = projectContext.project.id;
  } else {
    return { success: false, error: 'line_not_found' };
  }

  // record_inventory_movement refuses a return beyond what is neither used nor
  // returned; it answers a retry first, which a check here would refuse.
  const result = await recordMovement(admin, context, {
    itemId: input.expectedItemId ?? line.item_id,
    locationId: input.locationId,
    movementType: 'job_return',
    quantityDelta: quantity,
    jobId,
    projectId,
    jobMaterialLineId: line.id,
    reason: input.reason || (jobId ? 'Von Auftrag zurückgelegt' : 'Von Projekt zurückgelegt'),
    operationId: input.operationId,
  });
  if (!result.success) return result;

  refreshMaterialViews();
  return result;
}

/**
 * Records that taken material of a line was used (`verbraucht`). It moves no
 * stock: the material left the Lager at the take. The use event snapshots the
 * article's purchase cost, which this core never returns to the caller.
 */
export async function recordJobMaterialUseAs(
  context: ActionContext,
  input: {
    operationId: string;
    lineId: string;
    quantity: number;
    note?: string | null | undefined;
    /** The article the device saw; a line that holds another refuses the use. */
    expectedItemId?: string | null;
  },
): Promise<ActionResult<{ usedQuantity: number }, JobMaterialBookingError>> {
  const quantity = normalizeQuantity(input.quantity);
  if (quantity <= 0) return { success: false, error: 'quantity_required' };

  const admin = createSupabaseAdminClient();
  const { data: line, error: lineError } = await loggedRead(
    'recordJobMaterialUse: job_material_lines read failed',
    admin
      .from('job_material_lines')
      .select('id, job_id, project_id, item_id, status, taken_quantity')
      .eq('id', input.lineId)
      .eq('organization_id', context.orgId)
      .maybeSingle(),
  );
  if (lineError) return { success: false, error: 'load_failed' };
  if (!line) return { success: false, error: 'line_not_found' };

  // A job line needs the job's assignment; a project's own line stays with the office.
  const access = line.job_id
    ? await getJobContext(context, line.job_id)
    : line.project_id
      ? await getProjectContext(admin, context, line.project_id)
      : null;
  if (!access) return { success: false, error: 'line_not_found' };
  if (!access.success) return { success: false, error: accessError(access.error) };
  // Only a caller who may act on the line learns that the office removed it.
  if (line.status === 'cancelled') return { success: false, error: 'line_cancelled' };
  if (input.expectedItemId) {
    // A line's article changes only while nothing was taken or returned (the
    // filtered update in updateJobMaterialLine), and taken_quantity only grows.
    // So the article of a line that took something is the one the use books;
    // a line that took nothing has nothing to use, the database's answer too.
    if (toNumber(line.taken_quantity) <= 0) return { success: false, error: 'use_exceeds_taken' };
    if (input.expectedItemId !== line.item_id) return { success: false, error: 'line_changed' };
  }

  const { data, error } = await admin.rpc(
    'record_job_material_use',
    rpcArgs('record_job_material_use', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_job_material_line_id: line.id,
      p_quantity: quantity,
      p_note: cleanText(input.note),
      p_operation_id: input.operationId,
    }),
  );
  if (error) {
    if (error.message === 'use_exceeds_taken') return { success: false, error: 'use_exceeds_taken' };
    if (error.message === 'material_line_not_found') return { success: false, error: 'line_not_found' };
    if (error.message === 'material_unit_changed') return { success: false, error: 'material_unit_changed' };
    if (error.message === 'not_authorized') return { success: false, error: 'not_authorized' };
    if (error.message === 'material_idempotency_conflict')
      return { success: false, error: 'material_idempotency_conflict' };
    logError('recordJobMaterialUse: record_job_material_use failed', { code: error.code ?? 'unknown' });
    return { success: false, error: 'use_failed' };
  }
  refreshMaterialViews();
  return { success: true, usedQuantity: toNumber(data) };
}

/**
 * Whether the organization booked a take, use or return under the operation
 * id before, so field sync answers a resend `replayed`. A failed read answers
 * null. Only the kind reads it: the web's actions answer a repeat as a booking.
 */
export async function materialOperationBooked(
  context: ActionContext,
  operationId: string,
): Promise<boolean | null> {
  const admin = createSupabaseAdminClient();
  const [movement, use] = await Promise.all([
    loggedRead(
      'materialOperationBooked: inventory_movements read failed',
      admin
        .from('inventory_movements')
        .select('id')
        .eq('organization_id', context.orgId)
        .eq('operation_id', operationId)
        .maybeSingle(),
    ),
    loggedRead(
      'materialOperationBooked: job_material_use_events read failed',
      admin
        .from('job_material_use_events')
        .select('id')
        .eq('organization_id', context.orgId)
        .eq('operation_id', operationId)
        .maybeSingle(),
    ),
  ]);
  if (movement.error || use.error) return null;
  return movement.data !== null || use.data !== null;
}
