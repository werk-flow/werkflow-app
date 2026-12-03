import 'server-only';

import { logReadErrors } from '@/lib/data/read-request-cache';
import { readInBatches } from '@/lib/supabase/query-batches';
import { z } from '@/lib/zod';
import type { EquipmentReadContext } from './history-reads';
import { REPLACEMENT_PLAN_LIMIT } from './replacement-messages';
import type { EquipmentReplacementPlan, EquipmentRow } from './types';

const replacementPlanRowsSchema = z.array(
  z.object({
    plan_id: z.string(),
    plan_number: z.string(),
    plan_version: z.number(),
    plan_status: z.enum(['draft', 'active', 'suspended']),
    template_name: z.string(),
    next_due_date: z.string().nullable(),
  }),
);

const planScopeRowsSchema = z.array(
  z.object({
    id: z.string(),
    coverage: z.object({ coverage_number: z.string() }).nullable(),
    revision: z.object({ equipment: z.array(z.object({ count: z.number() })) }),
  }),
);

/** Each listed plan's contract number and how many Anlagen its current revision covers, which decide the dialog's default. */
async function readPlanScopes(context: EquipmentReadContext, planIds: string[]) {
  const { data, error } = await readInBatches(planIds, (batch) =>
    context.admin
      .from('maintenance_plans')
      .select(
        'id, coverage:maintenance_coverages!maintenance_plans_maintenance_coverage_id_organization_id_fkey(coverage_number), revision:maintenance_plan_revisions!maintenance_plans_current_revision_fkey(equipment:maintenance_plan_revision_equipment(count))',
      )
      .eq('organization_id', context.organizationId)
      .in('id', [...batch]),
  );
  const parsed = planScopeRowsSchema.safeParse(data ?? []);
  if (error || !parsed.success) {
    logReadErrors('loadReplacementPlans: plan scope read failed', error ?? { code: 'unexpected_row_shape' });
    throw new Error('installed_equipment_detail_failed');
  }
  return new Map(parsed.data.map((row) => [row.id, row]));
}

/**
 * The running plans a replacement of this equipment asks about, at most
 * REPLACEMENT_PLAN_LIMIT, and whether it has more; none when it cannot be
 * replaced.
 */
export async function loadReplacementPlans(
  context: EquipmentReadContext,
  row: EquipmentRow,
): Promise<{ plans: EquipmentReplacementPlan[]; overflow: boolean }> {
  if (!['active', 'inactive'].includes(row.state) || row.archived_at || row.voided_at) {
    return { plans: [], overflow: false };
  }
  const { data, error } = await context.admin.rpc('list_installed_equipment_replacement_plans', {
    p_organization_id: context.organizationId,
    p_equipment_id: row.id,
    // One row more than a replacement carries tells the dialog to refuse it.
    p_limit: REPLACEMENT_PLAN_LIMIT + 1,
  });
  const parsed = replacementPlanRowsSchema.safeParse(data ?? []);
  if (error || !parsed.success) {
    logReadErrors('loadReplacementPlans: read failed', error ?? { code: 'unexpected_row_shape' });
    throw new Error('installed_equipment_detail_failed');
  }
  const listed = parsed.data.slice(0, REPLACEMENT_PLAN_LIMIT);
  const scopes =
    listed.length > 0
      ? await readPlanScopes(
          context,
          listed.map((plan) => plan.plan_id),
        )
      : null;
  return {
    plans: listed.map((plan) => {
      const scope = scopes?.get(plan.plan_id);
      return {
        id: plan.plan_id,
        planNumber: plan.plan_number,
        version: plan.plan_version,
        status: plan.plan_status,
        templateName: plan.template_name,
        nextDueDate: plan.next_due_date,
        coversOtherEquipment: (scope?.revision.equipment[0]?.count ?? 0) > 1,
        coverageNumber: scope?.coverage?.coverage_number ?? null,
      };
    }),
    overflow: parsed.data.length > REPLACEMENT_PLAN_LIMIT,
  };
}
