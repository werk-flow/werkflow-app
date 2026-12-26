import 'server-only';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import {
  canHolderApproveTarget,
  type EffectiveResponsibilityHolder,
} from '@/lib/responsibilities/resolution';
import {
  getEffectiveResponsibilityHolderForActor,
  loadResponsibilityRuntimeState,
} from '@/lib/responsibilities/server';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { type OrgRole } from '@/lib/roles';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Tables } from '@werkflow/database-types';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { PENDING_CORRECTION_STATUSES } from './pending-projection';
import { readCorrectionSources } from './correction-sources';
import { correctionSource } from './entry-source';
import { isEffectiveFact } from './person-corrections';
import { readDaysOfEntries } from '@/lib/time-tracking/recorded-days';
import { breakThatEnds } from './shift-end';
import { personDayKey } from '@/lib/time-tracking/closed-period-dates';
import { TIME_ACTIVITY_LABELS } from '@/lib/time-tracking/types';
import { formatBerlinTime } from '@/lib/utils';
import { snapshotSegments } from './snapshot-segments';
import {
  isTimeCorrectionSnapshot,
  namesAnotherPerson,
  type CorrectionActivity,
  type TimeCorrectionSnapshot,
  type TimeCorrectionListResult,
  type TimeCorrectionRequest,
} from './types';

// The correction request list behind the approval queue, the history page
// and the provisional summary: one read, hydrated with names, the current
// revision and the caller's rights.

/** Which requests a list read selects in the database, before the page boundary. */
type CorrectionListFilter = {
  status: 'submitted' | 'open';
  subjectUserId?: string;
};

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;
type RequestRow = Tables<'time_correction_requests'>;
type RevisionRow = Tables<'time_correction_request_revisions'>;

type CallerView = {
  callerUserId: string;
  callerRole: OrgRole;
  holder: EffectiveResponsibilityHolder | null;
};

/** What the hydration reads beside the requests: roles, names and revisions. */
type RequestDetails = {
  roleByUser: Map<string, OrgRole>;
  nameByUser: Map<string, string | null>;
  revisionByKey: Map<string, RevisionRow>;
};

export async function readCorrectionRequestList(input: {
  organizationId: string;
  callerUserId: string;
  callerRole: OrgRole;
  filter: CorrectionListFilter;
  readBreakEnds?: typeof readApprovalBreakEnds | undefined;
}): Promise<TimeCorrectionListResult> {
  const { organizationId, callerUserId, callerRole, filter } = input;
  const admin = createSupabaseAdminClient();
  // The holder lookup answers null for "not responsible" and for a failed
  // read alike; a failed read must not hide the requests the caller reviews.
  const state = await loadResponsibilityRuntimeState(organizationId);
  if (!state) return { success: false, error: 'responsibility_load_failed' };
  const holder = await getEffectiveResponsibilityHolderForActor({
    organizationId,
    responsibility: 'time_approval',
    actorUserId: callerUserId,
  });
  // Complete on purpose: a newest-300 window hid older open requests from the
  // reviewer and from the provisional summary that counts them. An overflow
  // fails like a query error instead of showing a partial list.
  // An employee who reviews nobody sees only their own requests, so the
  // database selects them and the organization's history never reaches the bound.
  const ownRequestsOnly = callerRole === 'employee' && !holder;
  const { data: roots, error } = await readCompleteRows((from, to) => {
    let query = admin.from('time_correction_requests').select('*').eq('organization_id', organizationId);
    if (filter.status === 'submitted') query = query.eq('status', 'submitted');
    if (filter.status === 'open') query = query.in('status', [...PENDING_CORRECTION_STATUSES]);
    if (filter.subjectUserId) query = query.eq('subject_user_id', filter.subjectUserId);
    if (ownRequestsOnly) {
      query = query.or(`requested_by.eq.${callerUserId},subject_user_id.eq.${callerUserId}`);
    }
    return query.order('created_at', { ascending: false }).order('id').range(from, to);
  }, LIST_ROW_CAP);
  if (error) {
    logReadFailure('getTimeCorrectionRequests: requests failed', error);
    return { success: false, error: 'fetch_failed' };
  }
  // One person's requests are their time: only the record they hold now counts, for every caller.
  const listed = filter.subjectUserId
    ? roots.filter((request) => hasEffectiveSubject(request, state.recordByUser))
    : roots;
  return hydrateCorrectionRequests({
    admin,
    organizationId,
    callerUserId,
    callerRole,
    holder,
    roots: listed,
    readBreakEnds: input.readBreakEnds,
    recordByUser: state.recordByUser,
  });
}

/** The roles, names and revisions of the requests; null when a read fails. */
async function readRequestDetails(
  admin: AdminClient,
  organizationId: string,
  roots: RequestRow[],
): Promise<RequestDetails | null> {
  const requestIds = roots.map((request) => request.id);
  const userIds = [...new Set(roots.flatMap((request) => [request.requested_by, request.subject_user_id]))];
  const [memberships, profiles, revisions] = await Promise.all([
    readInBatches(userIds, (batch) =>
      admin
        .from('organization_members')
        .select('user_id, role')
        .eq('organization_id', organizationId)
        .in('user_id', [...batch]),
    ),
    readInBatches(userIds, (batch) =>
      admin
        .from('profiles')
        .select('id, first_name, last_name, email')
        .in('id', [...batch]),
    ),
    readInBatches(requestIds, (batch) =>
      readCompleteRows(
        (from, to) =>
          admin
            .from('time_correction_request_revisions')
            .select('*')
            .eq('organization_id', organizationId)
            .in('request_id', [...batch])
            .order('request_id')
            .order('revision')
            .range(from, to),
        LIST_ROW_CAP,
      ),
    ),
  ]);
  const detailError = memberships.error ?? profiles.error ?? revisions.error;
  if (detailError) {
    // Without roles or revisions the filter below would drop requests silently.
    logReadFailure('getTimeCorrectionRequests: request details failed', detailError);
    return null;
  }
  return {
    roleByUser: new Map(memberships.data.map((membership) => [membership.user_id, membership.role])),
    nameByUser: new Map(
      profiles.data.map((profile) => [
        profile.id,
        [profile.first_name, profile.last_name].filter(Boolean).join(' ') || profile.email,
      ]),
    ),
    revisionByKey: new Map(
      revisions.data.map((revision) => [`${revision.request_id}:${revision.revision}`, revision]),
    ),
  };
}

/**
 * Whether the request's subject still holds the employee record it was filed
 * on (`isEffectiveFact`). A request of a record its person no longer holds is
 * retained data of a removed employee to that person (docs/technical/security.md,
 * "Calendar correction input boundary").
 */
function hasEffectiveSubject(request: RequestRow, recordByUser: ReadonlyMap<string, string>): boolean {
  return isEffectiveFact(
    { userId: request.subject_user_id, employeeRecordId: request.subject_employee_record_id },
    recordByUser,
  );
}

/** Whether the caller's time-approval responsibility covers the request's subject. */
function holderCovers(caller: CallerView, request: RequestRow, details: RequestDetails): boolean {
  const targetRole = details.roleByUser.get(request.subject_user_id);
  return Boolean(
    caller.holder && targetRole && canHolderApproveTarget(caller.holder, request.subject_user_id, targetRole),
  );
}

/** The request as the list shows it; null when its current revision is missing or unreadable. */
function toCorrectionRequest(
  caller: CallerView,
  request: RequestRow,
  details: RequestDetails,
): TimeCorrectionRequest | null {
  const revision = details.revisionByKey.get(`${request.id}:${request.current_revision}`);
  if (
    !revision ||
    !isTimeCorrectionSnapshot(revision.before_snapshot) ||
    !isTimeCorrectionSnapshot(revision.proposed_snapshot)
  ) {
    return null;
  }
  return {
    id: request.id,
    organizationId: request.organization_id,
    subjectEmployeeRecordId: request.subject_employee_record_id,
    subjectUserId: request.subject_user_id,
    requestedBy: request.requested_by,
    kind: request.kind,
    status: request.status,
    currentRevision: request.current_revision,
    reviewedBy: request.reviewed_by,
    reviewedAt: request.reviewed_at,
    decisionComment: request.decision_comment,
    createdAt: request.created_at,
    updatedAt: request.updated_at,
    requesterName: details.nameByUser.get(request.requested_by) ?? 'Unbekannt',
    subjectName: details.nameByUser.get(request.subject_user_id) ?? 'Unbekannt',
    canReview: request.status === 'submitted' && holderCovers(caller, request, details),
    canWithdraw:
      request.requested_by === caller.callerUserId &&
      (request.status === 'submitted' || request.status === 'clarification_required'),
    // Only Admin and Büro move time to another person, on resubmission too.
    canResubmit:
      request.requested_by === caller.callerUserId &&
      request.status === 'clarification_required' &&
      (request.kind !== 'reassign' || canDoOfficeWork(caller.callerRole)) &&
      !namesAnotherPerson(request, revision.proposed_snapshot),
    activities: { before: [], proposed: [] },
    revision: {
      revision: revision.revision,
      reason: revision.reason,
      beforeSnapshot: revision.before_snapshot,
      proposedSnapshot: revision.proposed_snapshot,
      createdBy: revision.created_by,
      createdAt: revision.created_at,
    },
  };
}

/**
 * The selected requests with names, the current revision and the caller's
 * review and withdraw rights, in the selection order, limited to the ones
 * the caller may see. A missing or unreadable revision fails the read.
 *
 * A request belongs to the record it was filed on. Its subject sees it only
 * while they hold that record (`hasEffectiveSubject`), and so does its
 * requester. An approver sees it whoever holds the record now: every open
 * request blocks its month's close (`findPendingCorrectionRequest`), and a
 * correction filed before an offboarding still counts for payroll.
 * `list_time_correction_history_page` applies the same rule in the database.
 */
export async function hydrateCorrectionRequests(
  input: CallerView & {
    admin: AdminClient;
    organizationId: string;
    roots: RequestRow[];
    readBreakEnds?: typeof readApprovalBreakEnds | undefined;
    /** The employee record each person holds in the organization now (`loadResponsibilityRuntimeState`). */
    recordByUser: ReadonlyMap<string, string>;
  },
): Promise<TimeCorrectionListResult> {
  const { admin, organizationId, roots } = input;
  if (!roots.length) return { success: true, requests: [] };
  const details = await readRequestDetails(admin, organizationId, roots);
  if (!details) return { success: false, error: 'fetch_failed' };
  const visible = roots.filter((request) => {
    const effective = hasEffectiveSubject(request, input.recordByUser);
    if (request.subject_user_id === input.callerUserId) return effective;
    if (input.callerRole !== 'employee' || holderCovers(input, request, details)) return true;
    return request.requested_by === input.callerUserId && effective;
  });
  const requests: TimeCorrectionRequest[] = [];
  for (const request of visible) {
    const hydrated = toCorrectionRequest(input, request, details);
    // The submit RPC writes a request and its current revision together. A
    // missing or unreadable revision is a broken read, never a shorter list.
    if (!hydrated) {
      logError('getTimeCorrectionRequests: current revision missing or unreadable');
      return { success: false, error: 'fetch_failed' };
    }
    requests.push(hydrated);
  }
  const [jobLabels, ends] = await Promise.all([
    readJobLabels(admin, organizationId, requests),
    input.readBreakEnds
      ? input.readBreakEnds(admin, organizationId, requests, input.recordByUser).catch((error: unknown) => {
          logReadFailure('getTimeCorrectionRequests: break lookup failed', error);
          return null;
        })
      : new Map<TimeCorrectionSnapshot, string>(),
  ]);
  if (!jobLabels || !ends) return { success: false, error: 'fetch_failed' };
  const activities = (snapshot: TimeCorrectionSnapshot): CorrectionActivity[] =>
    snapshotSegments(snapshot.facts).map((segment) => {
      const until = segment.endedAt ?? ends.get(snapshot);
      return {
        times: `${formatBerlinTime(segment.startedAt)}–${until ? formatBerlinTime(until) : 'offen'}`,
        kind: TIME_ACTIVITY_LABELS[segment.activityKind],
        job: segment.jobId ? (jobLabels.get(segment.jobId) ?? null) : null,
      };
    });
  return {
    success: true,
    requests: requests.map((request) => ({
      ...request,
      activities: {
        before: activities(request.revision.beforeSnapshot),
        proposed: activities(request.revision.proposedSnapshot),
      },
    })),
  };
}

// Work before a break has no end in its own snapshot. Only the cards the caller can review
// need the approved timeline, shared by everyone with an open activity on the same Berlin day.
export async function readApprovalBreakEnds(
  admin: AdminClient,
  organizationId: string,
  requests: readonly TimeCorrectionRequest[],
  recordByUser: ReadonlyMap<string, string>,
): Promise<Map<TimeCorrectionSnapshot, string>> {
  const ends = new Map<TimeCorrectionSnapshot, string>();
  const open = requests.flatMap((request) => {
    if (!request.canReview) return [];
    const fact = request.revision.beforeSnapshot.facts.at(-1);
    if (
      !fact ||
      fact.entryType === 'clock_out' ||
      fact.entryType === 'break_start' ||
      fact.userId !== request.subjectUserId ||
      fact.employeeRecordId !== request.subjectEmployeeRecordId ||
      !isEffectiveFact(fact, recordByUser)
    ) {
      return [];
    }
    return [{ request, fact }];
  });
  if (!open.length) return ends;
  const requestIds = open.map(({ request }) => request.id);
  const facts = open.map(({ fact }) => fact);
  const [sources, recorded] = await Promise.all([
    readCorrectionSources(admin, organizationId, requestIds),
    readDaysOfEntries(admin, organizationId, facts, recordByUser),
  ]);
  if (!sources || !recorded) throw new Error('Correction sources or recorded time unavailable.');
  const approved = recorded.filter(
    (entry) => entry.status === 'approved' && entry.organizationId === organizationId,
  );
  const byDay = Map.groupBy(approved, personDayKey);
  for (const { request, fact } of open) {
    const revisionSources = sources.get(`${request.id}:${request.currentRevision}`);
    if (!revisionSources) throw new Error('Correction revision sources missing.');
    const entries = byDay.get(personDayKey(fact)) ?? [];
    const last = entries.findLast((entry) => {
      const source = correctionSource(entry);
      return revisionSources.some(({ kind, id }) => source?.kind === kind && source.id === id);
    });
    if (!last || last.entryType === 'clock_out') continue;
    const pause = breakThatEnds(entries, last);
    if (!pause) continue;
    const { beforeSnapshot, proposedSnapshot } = request.revision;
    for (const snapshot of [beforeSnapshot, proposedSnapshot]) {
      const tail = snapshot.facts.at(-1);
      if (
        tail &&
        tail.employeeRecordId === fact.employeeRecordId &&
        personDayKey(tail) === personDayKey(pause) &&
        Date.parse(tail.timestamp) < Date.parse(pause.timestamp)
      ) {
        ends.set(snapshot, pause.timestamp);
      }
    }
  }
  return ends;
}

function requestJobIds(request: TimeCorrectionRequest): string[] {
  return [
    ...new Set(
      [...request.revision.beforeSnapshot.facts, ...request.revision.proposedSnapshot.facts].flatMap(
        (fact) => (fact.jobId ? [fact.jobId] : []),
      ),
    ),
  ];
}

/** Each job the requests name, as number and title: what the card shows beside the times. Null when the read fails. */
async function readJobLabels(
  admin: AdminClient,
  organizationId: string,
  requests: readonly TimeCorrectionRequest[],
): Promise<Map<string, string> | null> {
  const jobIds = [...new Set(requests.flatMap(requestJobIds))];
  const { data, error } = await readInBatches(jobIds, (batch) =>
    admin
      .from('jobs')
      .select('id, job_number, title')
      .eq('organization_id', organizationId)
      .in('id', [...batch]),
  );
  if (error) {
    logReadFailure('getTimeCorrectionRequests: jobs failed', error);
    return null;
  }
  return new Map(
    data.map((job) => [job.id, [job.job_number, job.title].filter(Boolean).join(' · ') || 'Auftrag']),
  );
}
