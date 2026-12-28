'use server';

import type { ActionFailure } from '@/lib/action-result';
import { getAuthenticatedUser } from '@/lib/data/cached';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { resolveActionContextFor } from '@/lib/org/action-context';
import {
  getEffectiveResponsibilityHolderForActor,
  loadResponsibilityRuntimeState,
} from '@/lib/responsibilities/server';
import { logError } from '@/lib/logging';
import type { OrgRole } from '@/lib/roles';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { correctionHistoryVisibility } from './history-visibility';
import { approvalCards, hydrateCorrectionRequests, readCorrectionRequestList } from './request-list';
import { readCorrectionSources } from './correction-sources';
import { summarizePendingTime, type PendingTime, type ProvisionalTimeSummary } from './provisional-summary';
import { readRecordedTimeWindow } from './recorded-time';
import { keepEffectiveFacts } from './person-corrections';
import { groupPendingEntries } from '@/lib/time-tracking/pending-sessions';
import { toTimeEntry, type TimeEntry } from '@/lib/time-tracking/types';
import { getLocalDayEnd, getLocalDayStart } from '@werkflow/domain/berlin';
import type { TimeCorrectionHistoryResult, TimeCorrectionListResult, TimeCorrectionRequest } from './types';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

// The Server Actions that read time corrections: the approval queue, the
// history, the form options and the provisional summary. The provisional
// projection stays in actions.ts under its reviewed result-shape exception.

const correctionSummarySchema = z.object({ organizationId: uuidSchema, userId: uuidSchema });
const correctionListSchema = z.object({
  organizationId: uuidSchema,
  scope: z.literal('approvals'),
});
const correctionHistorySchema = z.object({
  organizationId: uuidSchema,
  page: z.number().int().min(1).max(1_000_000),
});
const historySelectionSchema = z.object({
  total: z.number().int().nonnegative(),
  ids: z.array(uuidSchema).max(LIST_PAGE_SIZE),
});

async function getMembershipRole(
  organizationId: string,
): Promise<{ success: true; role: OrgRole } | ActionFailure<'not_authenticated' | 'not_a_member'>> {
  const caller = await resolveActionContextFor(organizationId);
  return caller.success ? { success: true, role: caller.context.role } : caller;
}

/**
 * The approval queue of the active organization: the submitted requests,
 * selected in the database, so the queue never depends on the size of the
 * organization's history. The history pages through
 * `getTimeCorrectionHistoryPage`.
 */
export async function getTimeCorrectionRequests(
  organizationIdInput: string,
  scopeInput: 'approvals' = 'approvals',
): Promise<TimeCorrectionListResult> {
  const parsedInput = correctionListSchema.safeParse({
    organizationId: organizationIdInput,
    scope: scopeInput,
  });
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const { organizationId } = parsedInput.data;
  const user = await getAuthenticatedUser();
  if (!user) return { success: false, error: 'not_authenticated' };
  const caller = await getMembershipRole(organizationId);
  if (!caller.success) return caller;
  const callerRole = caller.role;
  return readCorrectionRequestList({
    organizationId,
    callerUserId: user.id,
    callerRole,
    filter: { status: 'submitted' },
    approvals: approvalCards,
  });
}

/**
 * One page of the correction history, newest first. The database applies
 * the caller's visibility (`correctionHistoryVisibility`), the count and
 * the page boundary; this reader hydrates the page rows only.
 */
export async function getTimeCorrectionHistoryPage(
  organizationIdInput: string,
  pageInput: number,
): Promise<TimeCorrectionHistoryResult> {
  const parsedInput = correctionHistorySchema.safeParse({
    organizationId: organizationIdInput,
    page: pageInput,
  });
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const { organizationId, page } = parsedInput.data;
  const user = await getAuthenticatedUser();
  if (!user) return { success: false, error: 'not_authenticated' };
  const caller = await getMembershipRole(organizationId);
  if (!caller.success) return caller;
  const callerRole = caller.role;
  // The holder lookup answers null for "not responsible" and for a failed
  // read alike; a failed read must not narrow the history silently.
  const state = await loadResponsibilityRuntimeState(organizationId);
  if (!state) return { success: false, error: 'responsibility_load_failed' };
  const holder = await getEffectiveResponsibilityHolderForActor({
    organizationId,
    responsibility: 'time_approval',
    actorUserId: user.id,
  });
  const admin = createSupabaseAdminClient();
  const selected = await admin.rpc('list_time_correction_history_page', {
    p_organization_id: organizationId,
    p_caller_user_id: user.id,
    p_visibility: correctionHistoryVisibility(callerRole, holder),
    p_page: page,
    p_page_size: LIST_PAGE_SIZE,
  });
  const selection = historySelectionSchema.safeParse(selected.data);
  if (selected.error || !selection.success) {
    logReadFailure('getTimeCorrectionHistoryPage: page selection failed', {
      code: selected.error?.code ?? 'malformed_page',
    });
    return { success: false, error: 'fetch_failed' };
  }
  const { data: rows, error } = await readInBatches(selection.data.ids, (batch) =>
    admin
      .from('time_correction_requests')
      .select('*')
      .eq('organization_id', organizationId)
      .in('id', [...batch]),
  );
  if (error) {
    logReadFailure('getTimeCorrectionHistoryPage: page rows failed', error);
    return { success: false, error: 'fetch_failed' };
  }
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const hydrated = await hydrateCorrectionRequests({
    admin,
    organizationId,
    callerUserId: user.id,
    callerRole,
    holder,
    recordByUser: state.recordByUser,
    roots: selection.data.ids.flatMap((id) => {
      const row = rowById.get(id);
      return row ? [row] : [];
    }),
  });
  if (!hydrated.success) return hydrated;
  return { success: true, page: { requests: hydrated.requests, total: selection.data.total } };
}

export type TimeCorrectionFormOptions = {
  people: Array<{
    employeeRecordId: string;
    userId: string;
    name: string;
    role: OrgRole;
  }>;
  currentEmployeeRecordId: string;
};

export async function getTimeCorrectionFormOptions(
  organizationIdInput: string,
): Promise<{ success: true; options: TimeCorrectionFormOptions } | ActionFailure> {
  const parsedOrganizationId = uuidSchema.safeParse(organizationIdInput);
  if (!parsedOrganizationId.success) return { success: false, error: 'invalid_input' };
  const organizationId = parsedOrganizationId.data;
  const user = await getAuthenticatedUser();
  if (!user) return { success: false, error: 'not_authenticated' };
  const caller = await getMembershipRole(organizationId);
  if (!caller.success) return caller;
  const admin = createSupabaseAdminClient();
  // The job picker searches open jobs on the server (`'entity-options'`, purpose `time-correction`).
  const [{ data: employees, error: employeeError }, { data: memberships, error: membershipError }] =
    await Promise.all([
      readCompleteRows(
        (from, to) =>
          admin
            .from('employee_records')
            .select('id, user_id')
            .eq('organization_id', organizationId)
            .not('user_id', 'is', null)
            .order('id')
            .range(from, to),
        LIST_ROW_CAP,
      ),
      readCompleteRows(
        (from, to) =>
          admin
            .from('organization_members')
            .select('user_id, role')
            .eq('organization_id', organizationId)
            .order('id')
            .range(from, to),
        LIST_ROW_CAP,
      ),
    ]);
  // The query selects only linked records, so every row carries a user id.
  const linked = employees.flatMap(({ id, user_id: userId }) => (userId !== null ? [{ id, userId }] : []));
  const userIds = linked.map((employee) => employee.userId);
  const { data: profiles, error: profileError } = await readInBatches(userIds, (batch) =>
    admin
      .from('profiles')
      .select('id, first_name, last_name, email')
      .in('id', [...batch]),
  );
  const optionsError = employeeError ?? membershipError ?? profileError;
  if (optionsError) {
    logReadFailure('getTimeCorrectionFormOptions: options failed', optionsError);
    return { success: false, error: 'fetch_failed' };
  }
  const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
  const roleById = new Map(memberships.map((membership) => [membership.user_id, membership.role]));
  const people = linked.flatMap(({ id: employeeRecordId, userId }) => {
    const role = roleById.get(userId);
    if (!role) return [];
    const profile = profileById.get(userId);
    return [
      {
        employeeRecordId,
        userId,
        name:
          [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') ||
          profile?.email ||
          'Unbekannt',
        role,
      },
    ];
  });
  const current = people.find((person) => person.userId === user.id);
  if (!current) return { success: false, error: 'subject_not_found' };
  return {
    success: true,
    options: {
      people,
      currentEmployeeRecordId: current.employeeRecordId,
    },
  };
}

export async function getProvisionalTimeSummary(rawInput: {
  organizationId: string;
  userId: string;
}): Promise<({ success: true } & ProvisionalTimeSummary) | ActionFailure> {
  const parsedInput = correctionSummarySchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const input = parsedInput.data;
  const user = await getAuthenticatedUser();
  if (!user) return { success: false, error: 'not_authenticated' };
  const caller = await getMembershipRole(input.organizationId);
  if (!caller.success) return caller;
  const role = caller.role;
  if (!canDoOfficeWork(role) && input.userId !== user.id) {
    return { success: false, error: 'not_authorized' };
  }
  const [result, submissions] = await Promise.all([
    readCorrectionRequestList({
      organizationId: input.organizationId,
      callerUserId: user.id,
      callerRole: role,
      filter: { status: 'open', subjectUserId: input.userId },
    }),
    readPendingSubmissions(input.organizationId, input.userId),
  ]);
  if (!result.success) return result;
  const pending =
    submissions && (await readPendingTime(input.organizationId, input.userId, result.requests, submissions));
  return pending
    ? { success: true, ...summarizePendingTime(pending) }
    : { success: false, error: 'fetch_failed' };
}

/**
 * The person's pending manual submissions, each as its entries in the groups
 * an approver decides (pending-sessions.ts); null when the read fails.
 */
async function readPendingSubmissions(organizationId: string, userId: string): Promise<TimeEntry[][] | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await readCompleteRows(
    (from, to) =>
      admin
        .from('time_entries')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('user_id', userId)
        .eq('status', 'pending')
        .eq('is_manual', true)
        .order('timestamp')
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (error) {
    logReadFailure('getProvisionalTimeSummary: pending entries read failed', error);
    return null;
  }
  return groupPendingEntries(data).map((group) => group.entries.map(toTimeEntry));
}

/**
 * What waits for a decision, with the recorded time of its days, of every day between them and of the
 * day before and after: the entry that ends or starts the changed time may lie there. Null when a
 * read fails.
 */
async function readPendingTime(
  organizationId: string,
  userId: string,
  requests: readonly TimeCorrectionRequest[],
  submissions: TimeEntry[][],
): Promise<PendingTime | null> {
  const changed = [
    ...requests.flatMap(({ revision }) => [
      ...revision.beforeSnapshot.facts,
      ...revision.proposedSnapshot.facts,
    ]),
    ...submissions.flat(),
  ];
  const nothing: PendingTime = {
    organizationId,
    userId,
    corrections: [],
    window: { fromMs: 0, toMs: 0 },
    submissions,
    recorded: { entries: [], applications: [] },
  };
  if (changed.length === 0) return nothing;
  const instants = changed.map(({ timestamp }) => Date.parse(timestamp));
  const firstDay = getLocalDayStart(new Date(Math.min(...instants)));
  const lastDay = getLocalDayEnd(new Date(Math.max(...instants)));
  const from = getLocalDayStart(new Date(firstDay.getTime() - 1));
  const to = getLocalDayEnd(new Date(lastDay.getTime() + 1));
  const admin = createSupabaseAdminClient();
  const read = await Promise.all([
    readCorrectionSources(
      admin,
      organizationId,
      requests.map(({ id }) => id),
    ),
    readRecordedTimeWindow(admin, {
      organizationId,
      // A reassignment changes the time of two people; only the person's own is counted.
      userIds: [...new Set([userId, ...changed.map((fact) => fact.userId)])],
      from: from.toISOString(),
      to: new Date(to.getTime() + 1).toISOString(),
      endRunningAt: new Date(),
    }),
    // The list read above loaded it in this GET. `recordByUser` names no person without access.
    loadResponsibilityRuntimeState(organizationId),
  ]).catch(() => null);
  const [sources, recorded, state] = read ?? [];
  if (!sources || !recorded || !state) {
    logError('getProvisionalTimeSummary: recorded time, sources or members read failed');
    return null;
  }
  return {
    ...nothing,
    window: { fromMs: from.getTime(), toMs: to.getTime() },
    corrections: requests.map(({ id, revision }) => ({
      id,
      revision,
      sources: sources.get(`${id}:${revision.revision}`) ?? [],
    })),
    recorded: {
      entries: recorded.entries,
      applications: keepEffectiveFacts(
        recorded.applications,
        new Map(state.members.map((member) => [member.userId, member.employeeRecordId])),
      ),
    },
  };
}
