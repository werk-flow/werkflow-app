import 'server-only';

// The first reads of the Aufgaben derivation, answered in one call
// (read_attention_first_sets, migration
// 20271222120102_read_open_attention_work.sql): what waits
// for the caller, and whether anything waits where only an owning domain's
// loader may say what. `./actions` reads it once per derivation and hands it
// to every derivation, so a derivation sends a request of its own only while
// its work is pending.

import { logReadFailure } from '@/lib/data/read-request-cache';
import type { ActionContext } from '@/lib/org/action-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isJsonRecord } from '@/lib/supabase/json';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { openAbsencesSchema, readOpenAbsences } from '@/lib/vacation/server';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { Constants } from '@werkflow/database-types';
import { accountDeletionSetSchema } from './account-deletion-tasks';
import { openExtraSetSchema } from './extra-tasks';
import { overdueJobSetSchema } from './job-tasks';
import { pendingApprovalSetSchema } from './ki-approval-tasks';
import { dueMaintenanceSetSchema } from './maintenance-due-tasks';
import { notificationWindowStartIso } from './resolution';
import { refusedPhoneSetSchema } from './refused-phone-tasks';
import { visitReportSetSchema } from './visit-report-tasks';

const enums = Constants.public.Enums;
/** Each set holds at most LIST_ROW_CAP + 1 rows; one more than the cap is an overflow and fails that set. */
const setOf = <Row extends z.ZodType>(row: Row) => z.array(row).max(LIST_ROW_CAP);

const approvalsSchema = z.object({
  time_entries_wait: z.boolean(),
  time_corrections_wait: z.boolean(),
  vacations_wait: z.boolean(),
  handover_jobs: setOf(
    z.object({
      id: uuidSchema,
      job_number: z.string().nullable(),
      title: z.string(),
      execution_version: z.number(),
      project_id: uuidSchema.nullable(),
      updated_at: z.string(),
      actual_completion_date: z.string().nullable(),
    }),
  ),
  handover_projects: setOf(
    z.object({
      id: uuidSchema,
      project_number: z.string().nullable(),
      name: z.string(),
      execution_version: z.number(),
      execution_state_override: z.enum(enums.work_execution_state).nullable(),
      status_override: z.enum(enums.project_status).nullable(),
      updated_at: z.string(),
      /** Its transitions to execution_complete: a later edit moves its updated_at, never these. */
      work_execution_events: z.array(z.object({ event_type: z.string(), created_at: z.string() })),
    }),
  ),
  /** The projects without an explicit state that have a finished job, with the states their jobs are in. */
  handover_candidates: setOf(
    z.object({
      project_id: uuidSchema,
      child_states: z.array(
        z.object({
          execution_state: z.enum(enums.work_execution_state).nullable(),
          status: z.enum(enums.job_status),
        }),
      ),
    }),
  ),
});

const personSetsSchema = z.object({
  own_record_id: uuidSchema.nullable(),
  dispatch_recipients: setOf(z.object({ revision_id: uuidSchema, dispatch_id: uuidSchema })),
  vacation_decisions: setOf(
    z.object({
      id: uuidSchema,
      status: z.string(),
      start_date: z.string(),
      end_date: z.string(),
      day_portion: z.string(),
      decided_at: z.string().nullable(),
      cancelled_at: z.string().nullable(),
      decision_comment: z.string().nullable(),
      cancellation_reason: z.string().nullable(),
    }),
  ),
  sickness_reports: setOf(
    z.object({
      id: uuidSchema,
      employee_record_id: uuidSchema,
      status: z.string(),
      start_date: z.string(),
      end_date: z.string().nullable(),
      day_portion: z.string(),
      reported_by: uuidSchema.nullable(),
      cancelled_by: uuidSchema.nullable(),
      cancelled_at: z.string().nullable(),
      updated_at: z.string(),
    }),
  ),
  /**
   * The organization's artifacts that wait for a review or a correction,
   * latest change first. Outside the office, only the caller's own session
   * says which of them they may see.
   */
  artifacts: setOf(
    z.object({
      id: uuidSchema,
      job_id: uuidSchema.nullable(),
      project_id: uuidSchema.nullable(),
      status: z.enum(enums.work_artifact_status),
      kind: z.enum(enums.work_artifact_kind),
      current_revision_id: uuidSchema.nullable(),
      version: z.number(),
    }),
  ),
  due_defects: setOf(
    z.object({
      revision_id: uuidSchema,
      due_date: z.string(),
      severity: z.enum(enums.work_artifact_defect_severity),
      state: z.enum(enums.work_artifact_defect_state),
      responsible_employee_record_id: uuidSchema.nullable(),
    }),
  ),
  /** Null for a person outside the office whom nobody named: they hold no approval. */
  approvals: approvalsSchema.nullable(),
});

const officeSetsSchema = z.object({
  ...overdueJobSetSchema.shape,
  ...dueMaintenanceSetSchema.shape,
  ...openExtraSetSchema.shape,
  ...pendingApprovalSetSchema.shape,
  ...visitReportSetSchema.shape,
  ...accountDeletionSetSchema.shape,
  ...refusedPhoneSetSchema.shape,
  approvals: approvalsSchema,
  requests: setOf(
    z.object({
      id: uuidSchema,
      request_number: z.string().nullable(),
      summary: z.string(),
      status: z.enum(enums.request_status),
      urgency: z.enum(enums.request_urgency),
      assigned_to: uuidSchema.nullable(),
      received_at: z.string(),
      callback_due_at: z.string().nullable(),
      callback_overdue: z.boolean(),
      owner_is_manager: z.boolean(),
    }),
  ),
  access_proposals: setOf(
    z.object({
      id: uuidSchema,
      job_id: uuidSchema,
      site_id: uuidSchema,
      proposed_by: uuidSchema.nullable(),
      proposed_at: z.string(),
    }),
  ),
  open_absences: openAbsencesSchema.refine((absences) => absences.vacations.length <= LIST_ROW_CAP),
  change_requests_wait: z.boolean(),
  join_requests_wait: z.boolean(),
  dispatch_challenges: setOf(
    z.object({
      id: uuidSchema,
      dispatch_id: uuidSchema,
      revision_id: uuidSchema,
      employee_record_id: uuidSchema,
      reason: z.string().nullable(),
    }),
  ),
  parking_reviews: setOf(
    z.object({
      id: uuidSchema,
      job_id: uuidSchema.nullable(),
      project_id: uuidSchema.nullable(),
      instruction_item_id: uuidSchema.nullable(),
      kind: z.enum(enums.work_blocker_kind),
      next_review_date: z.string(),
      responsible_employee_record_id: uuidSchema.nullable(),
      version: z.number(),
    }),
  ),
  manager_user_ids: z.array(uuidSchema),
  follow_ups: setOf(
    z.object({
      id: uuidSchema,
      client_id: uuidSchema,
      title: z.string(),
      due_at: z.string(),
      owner_user_id: uuidSchema,
    }),
  ),
  /** Per certification the earliest end anyone's has, with the days it warns ahead. */
  certification_ends: z.array(z.object({ valid_until: z.string(), warning_days: z.number() })),
});

type OfficeFirstSets = z.infer<typeof officeSetsSchema>;
export type OpenProposalRow = OfficeFirstSets['access_proposals'][number];
export type AttentionFirstSets = z.infer<typeof personSetsSchema> & {
  /** What only the office works on; null for everyone else. */
  office: OfficeFirstSets | null;
  missingSets: string[];
};

/** How far ahead an open follow-up already is a task. */
const FOLLOW_UP_WINDOW_DAYS = 90;

// Identity and the presence of the approval branch gate access. Never guess them.
// Drop a broken set in full, including the rows that happened to parse, and
// validate the remaining answer. Keep dependent work out when its rule is missing.
function parseFirstSets(data: unknown, isOffice: boolean): AttentionFirstSets | null {
  const person = personSetsSchema.safeParse(data);
  const office = isOffice ? officeSetsSchema.safeParse(data) : null;
  if (person.success && !office?.error)
    return { ...person.data, office: office?.data ?? null, missingSets: [] };
  logReadFailure('Incomplete attention sets', person.error ?? office?.error);
  if (!isJsonRecord(data)) return null;
  const remaining = { ...data };
  const approvals = isJsonRecord(data.approvals) ? { ...data.approvals } : null;
  const missing = new Set<string>();
  for (const {
    path: [key, nested],
  } of [...(person.error?.issues ?? []), ...(office?.error?.issues ?? [])]) {
    const field = key === 'approvals' ? nested : key;
    if (typeof field !== 'string' || field === 'own_record_id') return null;
    const target = key === 'approvals' ? approvals : remaining;
    if (!target) return null;
    missing.add(field);
    if (field === 'manager_user_ids') remaining.follow_ups = [];
    if (field === 'maintenance_lookahead_days') {
      remaining.configured_due_maintenance = [];
      remaining.maintenance_lookahead_days = 14;
    } else if (field === 'open_absences') {
      remaining.open_absences = { vacations: [], leaverWindows: [] };
    } else {
      target[field] = field.endsWith('_wait') ? false : [];
    }
  }
  if (approvals) remaining.approvals = approvals;
  const partial = personSetsSchema.safeParse(remaining);
  const partialOffice = isOffice ? officeSetsSchema.safeParse(remaining) : null;
  if (!partial.success || partialOffice?.error) return null;
  return { ...partial.data, office: partialOffice?.data ?? null, missingSets: [...missing] };
}

export async function readAttentionFirstSets(
  context: ActionContext,
  today: string,
): Promise<AttentionFirstSets | null> {
  const isOffice = canDoOfficeWork(context.role);
  const followUpsUntil = new Date();
  followUpsUntil.setUTCDate(followUpsUntil.getUTCDate() + FOLLOW_UP_WINDOW_DAYS);
  const { data, error } = await createSupabaseAdminClient().rpc('read_attention_first_sets', {
    p_organization_id: context.orgId,
    p_user_id: context.userId,
    p_is_office: isOffice,
    p_today: today,
    p_notices_from: notificationWindowStartIso(today),
    p_follow_ups_until: followUpsUntil.toISOString(),
    p_limit: LIST_ROW_CAP,
  });
  if (error) {
    logReadFailure('Failed to load the first sets of the attention derivation', error);
    return null;
  }
  const first = parseFirstSets(data, isOffice);
  // Only a complete absence list may answer the vacation queue's read.
  if (first?.office && !first.missingSets.includes('open_absences'))
    readOpenAbsences.provide({ data: first.office.open_absences, error: null }, context.orgId, today);
  return first;
}
