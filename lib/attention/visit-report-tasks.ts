// The office's „Besuch prüfen“ tasks behind the attention Server Actions in
// `./actions`: visits a field worker reported as teilweise or nicht möglich
// (lib/field-sync/visit-outcome.ts). The database returns per visit its latest
// report while nothing settled it, with the office's other pending sets
// (`./manager-sets`, read_manager_attention_sets), so they add no request.

import { jobDetailHref } from '@/lib/jobs/routes';
import { maintenancePlanSearchHref } from '@/lib/maintenance/workspace-page';
import { formatProfileName } from '@/lib/members/profile-name';
import type { ActionContext } from '@/lib/org/action-context';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import {
  JOB_VISIT_NOT_POSSIBLE_REASONS,
  type JobVisitNotPossibleReason,
} from '@werkflow/contracts/visit-outcome';
import type { ManagerAttentionSetsRead } from './manager-sets';
import type { AttentionTask } from './types';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

const NOT_POSSIBLE_LABELS: Record<JobVisitNotPossibleReason, string> = {
  customer_absent: 'Kunde nicht angetroffen',
  no_access: 'Kein Zutritt',
  customer_declined: 'Kunde lehnt ab',
  other: 'Anderer Grund',
};

// The job, visit and reporter of a report, with the job's project for its link and
// the plan of a maintenance visit's due item.
const reportBaseSchema = z.object({
  id: uuidSchema,
  job_id: uuidSchema,
  visit_id: uuidSchema.nullable(),
  // When the worker captured it on the phone, which can be long before the upload.
  captured_at: z.string(),
  job_number: z.string().nullable(),
  job_title: z.string(),
  project_id: uuidSchema.nullable(),
  project_number: z.string().nullable(),
  reporter_first_name: z.string().nullable(),
  reporter_last_name: z.string().nullable(),
  plan_number: z.string().nullable(),
});

const visitReportRowSchema = z.discriminatedUnion('outcome', [
  reportBaseSchema.extend({ outcome: z.literal('partial'), open_point: z.string() }),
  reportBaseSchema.extend({
    outcome: z.literal('not_possible'),
    not_possible_reason: z.enum(JOB_VISIT_NOT_POSSIBLE_REASONS),
    note: z.string().nullable(),
  }),
]);

/** The visit report set of read_manager_attention_sets; it holds at most LIST_ROW_CAP + 1 rows, one more is an overflow. */
export const visitReportSetSchema = z.object({
  visit_reports: z.array(visitReportRowSchema).max(LIST_ROW_CAP),
});

export type VisitReportRow = z.infer<typeof visitReportRowSchema>;

/** What is left, or why the visit was not possible, as the worker said it. */
function reportDetail(row: VisitReportRow): string {
  if (row.outcome === 'partial') return row.open_point;
  const reason = NOT_POSSIBLE_LABELS[row.not_possible_reason];
  return row.note ? `${reason}: ${row.note}` : reason;
}

/** One task per reported visit, oldest report first; the visit is the identity, else the report itself. */
function toVisitReportTasks(rows: readonly VisitReportRow[]): AttentionTask[] {
  return rows.map(
    (row): AttentionTask => ({
      sourceType: 'job_visit_review',
      sourceId: row.visit_id ?? row.id,
      jobLabel: row.job_number ? `${row.job_number} · ${row.job_title}` : row.job_title,
      jobHref: jobDetailHref(
        { id: row.job_id, jobNumber: row.job_number },
        row.project_id ? { id: row.project_id, projectNumber: row.project_number } : null,
      ),
      outcome: row.outcome,
      detail: reportDetail(row),
      reporterName: formatProfileName({
        first_name: row.reporter_first_name,
        last_name: row.reporter_last_name,
        email: null,
      }),
      reportedAt: row.captured_at,
      maintenanceHref: row.plan_number ? maintenancePlanSearchHref(row.plan_number) : null,
    }),
  );
}

/** Checking a visit and planning what follows is office work, so only Admin and Büro get these tasks. */
export async function deriveVisitReportTasks(
  context: ActionContext,
  managerSets: ManagerAttentionSetsRead,
): Promise<{ tasks: AttentionTask[]; failed: boolean }> {
  if (!canDoOfficeWork(context.role)) return { tasks: [], failed: false };
  const sets = await managerSets;
  if (sets.failed) return { tasks: [], failed: true };
  return { tasks: toVisitReportTasks(sets.visitReports), failed: false };
}
