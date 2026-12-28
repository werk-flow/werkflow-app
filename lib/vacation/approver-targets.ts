import 'server-only';
import type { AdminClient } from '@/lib/supabase/admin';
import { readCompleteRows, readInBatches, LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import type { Database } from '@werkflow/database-types';
import type { ActionResult } from '@/lib/action-result';
import {
  findEffectiveResponsibilityHolder,
  loadResponsibilityRuntimeState,
} from '@/lib/responsibilities/server';
import { canHolderApproveTarget } from '@/lib/responsibilities/resolution';
import {
  loadPlannedAssignedJobs,
  VACATION_COUNTING_RECORD_COLUMNS,
  type VacationCountingRecord,
} from './server';
import type { VacationRequestRow } from './types';
import { logError } from '@/lib/logging';

// The approver queues' target context: who each request belongs to, whether
// the actor may decide for them, and the conflict reads of the pending queue.
// Callers resolve the actor's organization and user id first.

export async function loadDecidableTargets(
  admin: AdminClient,
  { orgId, userId }: { orgId: string; userId: string },
  recordIds: string[],
): Promise<ActionResult<{ targets: Map<string, DecidableTarget>; userIds: string[] }>> {
  const readRecords = readInBatches(recordIds, (batch) =>
    admin
      .from('employee_records')
      .select(`user_id, first_name, last_name, ${VACATION_COUNTING_RECORD_COLUMNS}`)
      .eq('organization_id', orgId)
      .in('id', [...batch]),
  );
  const [state, { data: records, error: recordsError }] = await Promise.all([
    loadResponsibilityRuntimeState(orgId),
    readRecords,
  ]);
  if (!state) return { success: false, error: 'responsibility_load_failed' };
  if (recordsError) {
    logError('Failed to load request records:', recordsError);
    return { success: false, error: 'fetch_failed' };
  }
  const holder = findEffectiveResponsibilityHolder(state, {
    responsibility: 'leave_approval',
    actorUserId: userId,
  });
  const eligible = records.flatMap((record) => {
    if (!holder || !record.user_id) return [];
    const role = state.roleByUser.get(record.user_id);
    if (!role || !canHolderApproveTarget(holder, record.user_id, role)) return [];
    return [{ record, targetUserId: record.user_id }];
  });
  const targetUserIds = eligible.map((target) => target.targetUserId);
  const profiles = await readInBatches(targetUserIds, (batch) =>
    admin
      .from('profiles')
      .select('id, first_name, last_name')
      .in('id', [...batch]),
  );
  if (profiles.error) {
    logError('Failed to load request target profiles:', profiles.error);
    return { success: false, error: 'fetch_failed' };
  }
  const profileByUserId = new Map(profiles.data.map((row) => [row.id, row]));
  const targets = new Map<string, DecidableTarget>();
  for (const { record, targetUserId } of eligible) {
    targets.set(record.id, {
      recordId: record.id,
      countingRecord: record,
      targetUserId,
      personName: formatTargetName(record, profileByUserId.get(targetUserId)),
    });
  }
  const userIds = records.flatMap((record) => (record.user_id ? [record.user_id] : []));
  return { success: true, targets, userIds };
}

function formatTargetName(
  record: { first_name: string | null; last_name: string | null },
  profile: { first_name: string | null; last_name: string | null } | undefined,
): string {
  const firstName = profile?.first_name ?? record.first_name ?? '';
  const lastName = profile?.last_name ?? record.last_name ?? '';
  return `${firstName} ${lastName}`.trim() || 'Unbekannt';
}

export type DecidableTarget = {
  recordId: string;
  /** The record's entry and exit dates, which bound the days a request costs. */
  countingRecord: VacationCountingRecord;
  targetUserId: string;
  personName: string;
};

export type ActiveAbsence = Pick<
  Database['public']['Tables']['sickness_reports']['Row'],
  'employee_record_id' | 'start_date' | 'end_date'
>;

export type PlannedAssignedJobs = NonNullable<Awaited<ReturnType<typeof loadPlannedAssignedJobs>>>;

export type RequestSpan = { from: string; to: string };

/** The days from the earliest start to the latest end of the requests; null without a request. */
export function spanOfRequests(rows: VacationRequestRow[]): RequestSpan | null {
  const [first, ...others] = rows;
  if (!first) return null;
  return others.reduce(
    (span, row) => ({
      from: row.start_date < span.from ? row.start_date : span.from,
      to: row.end_date > span.to ? row.end_date : span.to,
    }),
    { from: first.start_date, to: first.end_date },
  );
}

// A report stays 'reported' after it ends, so only the span keeps this read
// from growing with each person's sickness history. An open end reaches every
// later day. The span holds every request, so each request's own overlap check
// sees all the reports it needs.
export async function loadActiveAbsences(
  admin: AdminClient,
  orgId: string,
  recordIds: string[],
  span: RequestSpan,
): Promise<ActiveAbsence[] | null> {
  const { data: activeAbsenceRows, error: absenceError } = await readInBatches(recordIds, (batch) =>
    readCompleteRows(
      (from, to) =>
        admin
          .from('sickness_reports')
          .select('employee_record_id, start_date, end_date')
          .eq('organization_id', orgId)
          .eq('status', 'reported')
          .in('employee_record_id', [...batch])
          .lte('start_date', span.to)
          .or(`end_date.gte.${span.from},end_date.is.null`)
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (absenceError) {
    logError('Error fetching active absences for vacation approvals:', absenceError);
    return null;
  }
  return activeAbsenceRows;
}
