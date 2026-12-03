import 'server-only';

import { createHash } from 'node:crypto';
import type { ActionResult } from '@/lib/action-result';
import { logReadErrors } from '@/lib/data/read-request-cache';
import { readAllRows, readInBatches, LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { z } from '@/lib/zod';
import type { EquipmentReadContext } from './history-reads';

const dueEventsSchema = z.array(
  z.object({
    maintenance_due_work_id: z.string(),
    idempotency_key: z.string(),
    before_snapshot: z.object({ due_date: z.string().date(), maintenance_plan_revision_id: z.string() }),
  }),
);

/** Revision links are immutable; use the recorded revision, not the plan's current equipment. */
async function readPredecessorRevisions(
  context: EquipmentReadContext,
  revisionIds: string[],
  predecessorId: string,
) {
  const result = await readInBatches(revisionIds, (batch) =>
    context.admin
      .from('maintenance_plan_revision_equipment')
      .select('maintenance_plan_revision_id')
      .eq('organization_id', context.organizationId)
      .eq('equipment_id', predecessorId)
      .in('maintenance_plan_revision_id', [...batch]),
  );
  const parsed = z.array(z.object({ maintenance_plan_revision_id: z.string() })).safeParse(result.data);
  if (result.error || !parsed.success) {
    logReadErrors(
      'readReplacementRenewalDate: revision read failed',
      result.error ?? { code: 'unexpected_row_shape' },
    );
    return null;
  }
  return new Set(parsed.data.map((row) => row.maintenance_plan_revision_id));
}

/** Read the obligations this exact replacement ended, after any visit completed while its form was open. */
export async function readReplacementRenewalDate(
  context: EquipmentReadContext,
  input: {
    predecessorId: string;
    planId: string;
    replacementKey: string;
  },
): Promise<ActionResult<{ nextDueDate: string | null }>> {
  const { admin, organizationId } = context;
  const replacementKey = input.replacementKey.toLowerCase();
  const planId = input.planId.toLowerCase();
  const predecessorId = input.predecessorId.toLowerCase();
  const hash = createHash('md5').update(`${replacementKey}:${planId}`).digest('hex');
  const planKey = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20)}`;
  const ended = await admin
    .from('maintenance_plan_events')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('maintenance_plan_id', planId)
    .eq('request_operation', 'equipment_replace')
    .eq('idempotency_key', planKey)
    .eq('request_payload->>endedWithEquipmentId', predecessorId)
    .maybeSingle();
  if (ended.error) {
    logReadErrors('readReplacementRenewalDate: plan read failed', ended.error);
    return { success: false, error: 'installed_equipment_load_failed' };
  }
  if (!ended.data) return { success: false, error: 'installed_equipment_not_found' };
  const events = await readAllRows(
    (from, to) =>
      admin
        .from('maintenance_due_work_events')
        .select('maintenance_due_work_id, idempotency_key, before_snapshot')
        .eq('organization_id', organizationId)
        .eq('request_operation', 'equipment_replace')
        .eq('event_type', 'cancelled')
        .eq('request_payload->>endedWithEquipmentId', predecessorId)
        .eq('before_snapshot->>maintenance_plan_id', planId)
        .order('id')
        .range(from, to),
    { cap: LIST_ROW_CAP },
  );
  const parsed = dueEventsSchema.safeParse(events.data);
  if (events.error || events.overflow || !parsed.success) {
    logReadErrors(
      'readReplacementRenewalDate: due events read failed',
      events.error ?? { code: 'unexpected_row_shape' },
    );
    return { success: false, error: 'installed_equipment_load_failed' };
  }
  const endedItems = parsed.data.filter(
    (event) =>
      event.idempotency_key.replaceAll('-', '') ===
      createHash('md5').update(`${replacementKey}:${event.maintenance_due_work_id}`).digest('hex'),
  );
  const revisions = await readPredecessorRevisions(
    context,
    endedItems.map((event) => event.before_snapshot.maintenance_plan_revision_id),
    predecessorId,
  );
  if (!revisions) return { success: false, error: 'installed_equipment_load_failed' };
  const dates = endedItems
    .filter((event) => revisions.has(event.before_snapshot.maintenance_plan_revision_id))
    .map((event) => event.before_snapshot.due_date)
    .sort();
  return { success: true, nextDueDate: dates[0] ?? null };
}
