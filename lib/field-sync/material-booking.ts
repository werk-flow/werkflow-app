import 'server-only';

import {
  materialOperationBooked,
  recordJobMaterialUseAs,
  returnJobMaterialAs,
  takeJobMaterialAs,
  type JobMaterialBookingError,
} from '@/lib/inventory/job-material-booking';
import type { ActionResult } from '@/lib/action-result';
import type { ActionContext } from '@/lib/org/action-context';
import { materialBookingPayloadSchema, type MaterialBookingPayload } from '@werkflow/contracts/material';
import { FORBIDDEN, INVALID, UNAVAILABLE, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';

// The `material.booking` operation of field sync v1: a take, use or return on
// a job's material line that the phone recorded, possibly without signal,
// booked through the same cores as the web's material dialog (decision record
// 0010, the material booking amendment). The envelope's operation id is the
// booking's retry key. Server state wins: a line the office removed or
// changed, and material the server no longer counts as taken or in stock, are
// conflicts the device shows with the server's line.

const NOT_FOUND: FieldSyncVerdict = { outcome: 'rejected', code: 'not_found' };
const OFFICE_CHANGED: FieldSyncVerdict = { outcome: 'conflict', code: 'office_changed' };
const STATE_MOVED: FieldSyncVerdict = { outcome: 'conflict', code: 'version_conflict' };

/** Every way a booking writes nothing, with its outcome. TypeScript fails on an unmapped code. */
const REFUSAL_VERDICTS: Record<JobMaterialBookingError, FieldSyncVerdict> = {
  invalid_input: INVALID,
  quantity_required: INVALID,
  item_required: INVALID,
  // The assignment or the role went, or the line is a project's own, which stays with the office.
  not_authorized: FORBIDDEN,
  // An id the organization does not hold: another organization's, or never there.
  job_not_found: NOT_FOUND,
  project_not_found: NOT_FOUND,
  line_not_found: NOT_FOUND,
  item_not_found: NOT_FOUND,
  location_not_found: NOT_FOUND,
  // The office removed the line, changed its article or the article's unit, or archived the article or Lager.
  line_cancelled: OFFICE_CHANGED,
  line_changed: OFFICE_CHANGED,
  material_unit_changed: OFFICE_CHANGED,
  item_unavailable: OFFICE_CHANGED,
  location_unavailable: OFFICE_CHANGED,
  // The server counts less taken or in stock than the device did: stock follows the online rule.
  use_exceeds_taken: STATE_MOVED,
  return_exceeds_taken: STATE_MOVED,
  stock_would_go_negative: STATE_MOVED,
  stock_reserved: STATE_MOVED,
  material_idempotency_conflict: { outcome: 'rejected', code: 'idempotency_conflict' },
  load_failed: UNAVAILABLE,
  movement_failed: UNAVAILABLE,
  use_failed: UNAVAILABLE,
};

function book(
  context: ActionContext,
  operationId: string,
  payload: MaterialBookingPayload,
): Promise<ActionResult<object, JobMaterialBookingError>> {
  if (payload.action === 'use') {
    const { lineId, itemId, quantity, note } = payload;
    return recordJobMaterialUseAs(context, { operationId, lineId, quantity, note, expectedItemId: itemId });
  }
  if (payload.action === 'return') {
    const { lineId, itemId, locationId, quantity, note } = payload;
    return returnJobMaterialAs(context, {
      operationId,
      lineId,
      locationId,
      quantity,
      reason: note,
      expectedItemId: itemId,
    });
  }
  const { jobId, lineId, itemId, newLine, locationId, quantity, note } = payload;
  const take = { operationId, jobId, locationId, quantity, reason: note };
  // A new line is an unplanned take onto the line id the device made; an
  // existing line books only while it still holds the article the device saw.
  return takeJobMaterialAs(
    context,
    newLine
      ? { ...take, lineId: null, itemId, newLineId: lineId, expectedItemId: null }
      : { ...take, lineId, itemId: null, newLineId: null, expectedItemId: itemId },
  );
}

/** Books one `material.booking` operation for a caller whose membership in the organization is established. */
export async function replayMaterialBooking(
  context: ActionContext,
  operation: { operationId: string; payload: unknown },
): Promise<FieldSyncVerdict> {
  const payload = materialBookingPayloadSchema.safeParse(operation.payload);
  if (!payload.success) return INVALID;
  const bookedBefore = await materialOperationBooked(context, operation.operationId);
  if (bookedBefore === null) return UNAVAILABLE;
  const result = await book(context, operation.operationId, payload.data);
  if (!result.success) {
    // A booked line's article never changes, so a booked id that meets
    // another article carries another request, not an office change.
    if (bookedBefore && result.error === 'line_changed')
      return REFUSAL_VERDICTS.material_idempotency_conflict;
    return REFUSAL_VERDICTS[result.error];
  }
  return bookedBefore ? { outcome: 'replayed', code: 'replayed' } : { outcome: 'accepted', code: 'accepted' };
}
