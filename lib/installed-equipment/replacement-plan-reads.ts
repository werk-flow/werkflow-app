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

const countSchema = z.array(z.object({ count: z.number() }));

const planScopeRowsSchema = z.array(
  z.object({
    id: z.string(),
    maintenance_coverage_id: z.string().nullable(),
    coverage: z
      .object({
        id: z.string(),
        coverage_number: z.string(),
        client_id: z.string(),
        site_id: z.string().nullable(),
        description: z.string().nullable(),
        operational_note: z.string().nullable(),
      })
      .nullable(),
    revision: z.object({
      template_version_id: z.string(),
      interval_months: z.number(),
      due_window_before_days: z.number(),
      due_window_after_days: z.number(),
      planned_duration_minutes: z.number(),
      next_due_basis: z.enum(['planned_due_date', 'actual_completion_date']),
      operational_instructions: z.string().nullable(),
      equipment: countSchema,
    }),
  }),
);

/** Each listed plan's current terms and contract, read through the existing plan-scope embed. */
async function readPlanScopes(context: EquipmentReadContext, planIds: string[]) {
  const { data, error } = await readInBatches(planIds, (batch) =>
    context.admin
      .from('maintenance_plans')
      .select(
        'id, maintenance_coverage_id, coverage:maintenance_coverages!maintenance_plans_maintenance_coverage_id_organization_id_fkey(id, coverage_number, client_id, site_id, description, operational_note), revision:maintenance_plan_revisions!maintenance_plans_current_revision_fkey(template_version_id, interval_months, due_window_before_days, due_window_after_days, planned_duration_minutes, next_due_basis, operational_instructions, equipment:maintenance_plan_revision_equipment(count))',
      )
      .eq('organization_id', context.organizationId)
      .in('id', [...batch]),
  );
  const parsed = planScopeRowsSchema.safeParse(data ?? []);
  if (
    error ||
    !parsed.success ||
    parsed.data.length !== planIds.length ||
    parsed.data.some((plan) => plan.maintenance_coverage_id !== (plan.coverage?.id ?? null))
  ) {
    logReadErrors('loadReplacementPlans: plan scope read failed', error ?? { code: 'unexpected_row_shape' });
    throw new Error('installed_equipment_detail_failed');
  }
  return new Map(parsed.data.map((plan) => [plan.id, plan]));
}

/**
 * The running plans a replacement of this equipment asks about, at most
 * REPLACEMENT_PLAN_LIMIT, and whether it has more; none when it cannot be
 * replaced. Each plan carries its terms and contract for the renewal the
 * dialog offers once the plan ends.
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
  if (listed.length === 0) return { plans: [], overflow: false };
  const planDetails = await readPlanScopes(
    context,
    listed.map((plan) => plan.plan_id),
  );
  return {
    plans: listed.flatMap((plan) => {
      const detail = planDetails.get(plan.plan_id);
      // Missing related data must not silently hide a plan or its renewal offer.
      if (!detail) throw new Error('installed_equipment_detail_failed');
      const { revision, coverage } = detail;
      return [
        {
          id: plan.plan_id,
          planNumber: plan.plan_number,
          version: plan.plan_version,
          status: plan.plan_status,
          templateName: plan.template_name,
          nextDueDate: plan.next_due_date,
          coversOtherEquipment: (revision.equipment[0]?.count ?? 0) > 1,
          terms: {
            templateVersionId: revision.template_version_id,
            intervalMonths: revision.interval_months,
            dueWindowBeforeDays: revision.due_window_before_days,
            dueWindowAfterDays: revision.due_window_after_days,
            plannedDurationMinutes: revision.planned_duration_minutes,
            nextDueBasis: revision.next_due_basis,
            operationalInstructions: revision.operational_instructions,
          },
          contract: coverage
            ? {
                id: coverage.id,
                coverageNumber: coverage.coverage_number,
                clientId: coverage.client_id,
                siteId: coverage.site_id,
                description: coverage.description,
                operationalNote: coverage.operational_note,
              }
            : null,
        },
      ];
    }),
    overflow: parsed.data.length > REPLACEMENT_PLAN_LIMIT,
  };
}
