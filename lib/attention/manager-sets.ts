import 'server-only';

// The pending office sets of a manager's attention derivation, read in one
// call (read_office_attention_sets, migration
// 20271222120011_request_the_deletion_of_an_account.sql): the open requests, the
// field workers' open access proposals, the open jobs whose visits are over,
// the configured open due maintenance candidates, the open Nachträge, the
// visits field workers reported as teilweise or nicht möglich, the caller's
// own WerkFlow KI changes that wait for their confirmation, the
// organization's waiting WerkFlow KI memory proposals, and the members who
// asked for their account to be deleted. `./actions` starts the
// read once per derivation and hands the promise to every derivation that
// needs it, so the access proposal, overdue job and due maintenance tasks add
// no backend request (lab.office.cold-start).

import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isJsonRecord } from '@/lib/supabase/json';
import { Constants } from '@werkflow/database-types';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { accountDeletionSetSchema, type AccountDeletionRow } from './account-deletion-tasks';
import { openExtraSetSchema, type OpenExtraRow } from './extra-tasks';
import { overdueJobSetSchema, type OverdueJobRow } from './job-tasks';
import {
  type MemoryProposalRow,
  pendingApprovalSetSchema,
  type PendingApprovalRow,
} from './ki-approval-tasks';
import { dueMaintenanceSetSchema, type DueMaintenanceRow } from './maintenance-due-tasks';
import { visitReportSetSchema, type VisitReportRow } from './visit-report-tasks';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

// Every column is non-null but the number, the owner and the callback.
const openRequestRowSchema = z.object({
  id: uuidSchema,
  request_number: z.string().nullable(),
  summary: z.string(),
  status: z.enum(Constants.public.Enums.request_status),
  urgency: z.enum(Constants.public.Enums.request_urgency),
  assigned_to: uuidSchema.nullable(),
  received_at: z.string(),
  callback_due_at: z.string().nullable(),
  callback_overdue: z.boolean(),
  owner_is_manager: z.boolean(),
});

const openProposalRowSchema = z.object({
  id: uuidSchema,
  job_id: uuidSchema,
  site_id: uuidSchema,
  proposed_by: uuidSchema.nullable(),
  proposed_at: z.string(),
});

// Each set holds at most LIST_ROW_CAP + 1 rows; one more than the cap is an overflow.
const setsSchema = overdueJobSetSchema.extend({
  ...dueMaintenanceSetSchema.shape,
  ...openExtraSetSchema.shape,
  ...pendingApprovalSetSchema.shape,
  ...visitReportSetSchema.shape,
  ...accountDeletionSetSchema.shape,
  requests: z.array(openRequestRowSchema).max(LIST_ROW_CAP),
  access_proposals: z.array(openProposalRowSchema).max(LIST_ROW_CAP),
});

type OpenRequestRow = z.infer<typeof openRequestRowSchema>;
export type OpenProposalRow = z.infer<typeof openProposalRowSchema>;

/** The sets, none for a viewer who is no manager, or `failed` for a read, shape or overflow failure. */
export type ManagerAttentionSetsRead = Promise<
  | {
      failed: false;
      requests: OpenRequestRow[];
      accessProposals: OpenProposalRow[];
      overdueJobs: OverdueJobRow[];
      dueMaintenance: DueMaintenanceRow[];
      orderExtras: OpenExtraRow[];
      maintenanceLookaheadDays: number;
      kiApprovals: PendingApprovalRow[];
      visitReports: VisitReportRow[];
      kiMemoryProposals: MemoryProposalRow[];
      accountDeletions: AccountDeletionRow[];
    }
  | { failed: true }
>;

export async function readManagerAttentionSets(context: ActionContext): ManagerAttentionSetsRead {
  if (!canDoOfficeWork(context.role)) {
    return {
      failed: false,
      requests: [],
      accessProposals: [],
      overdueJobs: [],
      dueMaintenance: [],
      orderExtras: [],
      maintenanceLookaheadDays: 14,
      kiApprovals: [],
      visitReports: [],
      kiMemoryProposals: [],
      accountDeletions: [],
    };
  }
  const { data, error } = await createSupabaseAdminClient().rpc('read_office_attention_sets', {
    p_organization_id: context.orgId,
    p_user_id: context.userId,
    p_limit: LIST_ROW_CAP,
  });
  // Parse only the selected window: the unused legacy window may overflow.
  const selectedSets =
    isJsonRecord(data) && 'configured_due_maintenance' in data
      ? { ...data, due_maintenance: data.configured_due_maintenance }
      : data;
  const parsed = setsSchema.safeParse(selectedSets);
  if (error || !parsed.success) {
    logError('Failed to load the pending office sets', error ?? parsed.error);
    return { failed: true };
  }
  return {
    failed: false,
    requests: parsed.data.requests,
    accessProposals: parsed.data.access_proposals,
    overdueJobs: parsed.data.overdue_jobs,
    dueMaintenance: parsed.data.due_maintenance,
    orderExtras: parsed.data.order_extras,
    maintenanceLookaheadDays: parsed.data.maintenance_lookahead_days,
    kiApprovals: parsed.data.ai_approvals,
    visitReports: parsed.data.visit_reports,
    kiMemoryProposals: parsed.data.ai_memory_proposals,
    accountDeletions: parsed.data.account_deletion_requests,
  };
}
