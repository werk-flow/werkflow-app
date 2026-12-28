import 'server-only';
import { readJobAssignmentOfUser, readOrganizationJob } from '@/lib/jobs/job-access-reads';
import type { OrgRole } from '@/lib/roles';
import type { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { formatBerlinLocalDate, getBusinessTodayIso, getLocalDayEnd } from '@werkflow/domain/berlin';
import { countsAsTime } from '@werkflow/domain/time-entries';
import type { z } from '@/lib/zod';
import { verifyCurrentMembership } from './action-access';
import type { addManualEntryInputSchema } from './action-schemas';
import { deriveCurrentClockState, determineApprovalStatus, hasOpenSession } from './helpers';
import { getOpenSessionOrgsForUserOnDay } from './open-session-orgs';
import { faultOfNewEntries, readRecordedDay } from './recorded-days';
import type { AddManualEntryResult, ManualEntryInput, TimeEntry, TimeEntryType } from './types';
import { validateManualEntries, validateManualEntryJobOwnership } from './validation';
import { closesDayBefore } from './work-sessions';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { canAdminister } from '@/lib/org/can-administer';

// The checks addManualEntry (entry-write-actions.ts) runs on an authorized
// submission before it inserts: the day's rules, the job, the approval status
// and a session open in another organization. The action resolves the caller,
// the target's role and the closed periods first.

function getManualEntryJobId(entryType: TimeEntry['entryType'], jobId?: string | null): string | null {
  if (entryType !== 'clock_in') {
    return null;
  }

  return jobId ?? null;
}

type ManualEntryDraft = { entryType: TimeEntryType; timestamp: string; jobId: string | null };

function isBeforeBerlinToday(timestamp: string): boolean {
  return formatBerlinLocalDate(timestamp) < getBusinessTodayIso();
}

/** The new entries as the day rules read them beside the recorded ones. */
function simulatedEntries(
  target: { userId: string; organizationId: string },
  drafts: readonly ManualEntryInput[],
): TimeEntry[] {
  return drafts.map(({ entryType, timestamp }, index) => ({
    id: `simulated-${index}`,
    userId: target.userId,
    organizationId: target.organizationId,
    entryType,
    timestamp,
    isManual: true,
    jobId: null,
    status: 'pending',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  }));
}

/**
 * Cross-org guard: when the day, new entries included, leaves the target
 * clocked in, a session open in another organization refuses them; null when
 * nothing refuses them. The refusal names that organization only to a caller
 * who is a current member of it.
 */
async function refuseOpenSessionElsewhere(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  target: { userId: string; organizationId: string; day: Date },
  wouldBeClockedIn: boolean,
): Promise<AddManualEntryResult | null> {
  if (!wouldBeClockedIn) return null;
  const openOrgs = await getOpenSessionOrgsForUserOnDay(admin, target.userId, target.day);
  if (!openOrgs) return { success: false, error: 'fetch_failed' };
  const openOther = openOrgs.find((o) => o.organizationId !== target.organizationId);
  if (!openOther) return null;
  const callerRoleThere = await verifyCurrentMembership(openOther.organizationId);
  if (!callerRoleThere) return { success: false, error: 'working_in_other_org' };
  return { success: false, error: 'working_in_other_org', otherOrgName: openOther.organizationName };
}

/**
 * The entries with the job on their clock-in only, or the refusal of that job:
 * it lies in the organization, and an employee's entry names only a job the
 * employee is assigned to, as the live clock requires.
 */
async function attachManualEntryJob(
  params: {
    organizationId: string;
    targetUserId: string;
    entries: ReadonlyArray<{ entryType: TimeEntryType; timestamp: string }>;
    jobId?: string | null | undefined;
  },
  targetRole: OrgRole,
): Promise<{ entries: ManualEntryDraft[] } | { refusal: AddManualEntryResult }> {
  const { organizationId, targetUserId, entries, jobId } = params;
  const drafts = entries.map((entry) => ({
    entryType: entry.entryType,
    timestamp: entry.timestamp,
    jobId: getManualEntryJobId(entry.entryType, jobId),
  }));
  const ownership = validateManualEntryJobOwnership(drafts);
  if (!ownership.valid) return { refusal: { success: false, ...ownership.failure } };
  const namedJobId = drafts.find((draft) => draft.jobId)?.jobId;
  if (!namedJobId) return { entries: drafts };
  const [job, assignment] = await Promise.all([
    readOrganizationJob(organizationId, namedJobId),
    targetRole === 'employee' ? readJobAssignmentOfUser(organizationId, namedJobId, targetUserId) : null,
  ]);
  if (job.error || assignment?.error) return { refusal: { success: false, error: 'load_failed' } };
  if (!job.data) return { refusal: { success: false, error: 'job_not_found' } };
  if (assignment && !assignment.data) return { refusal: { success: false, error: 'job_not_assigned' } };
  return { entries: drafts };
}

/**
 * The entries as they would be inserted, with their approval status, or the
 * refusal of the submission.
 */
export async function stageManualEntries(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  input: {
    params: z.infer<typeof addManualEntryInputSchema>;
    day: Date;
    callerRole: OrgRole;
    callerId: string;
    targetRole: OrgRole;
  },
): Promise<{ entries: ManualEntryDraft[]; status: TimeEntry['status'] } | { refusal: AddManualEntryResult }> {
  const { params, day: targetDay, callerRole, targetRole } = input;
  const { organizationId, targetUserId, entries } = params;
  const timeEntries = await readRecordedDay(admin, { organizationId, userId: targetUserId, day: targetDay });
  if (!timeEntries) return { refusal: { success: false, error: 'fetch_failed' } };

  // Validate the new entries
  const validationResult = validateManualEntries(timeEntries, entries, {
    allowFutureTimestamps: canAdminister(callerRole),
  });
  if (!validationResult.valid) return { refusal: { success: false, ...validationResult.failure } };
  const added = simulatedEntries({ userId: targetUserId, organizationId }, entries);
  const dayEntries = [...timeEntries, ...added];
  const fault = faultOfNewEntries(dayEntries, new Set(added.map(({ id }) => id)));
  if (fault) return { refusal: { success: false, ...fault } };

  // The clock stops at 23:59:59.999, but the recorded day also includes a closing midnight.
  const endsAtMidnight = timeEntries.some(
    (entry) => entry.entryType === 'clock_out' && countsAsTime(entry) && closesDayBefore(entry),
  );
  const clockInTime = endsAtMidnight
    ? null
    : deriveCurrentClockState(dayEntries, getLocalDayEnd(targetDay)).clockInTime;
  const openStart = clockInTime === null ? null : Date.parse(clockInTime);
  if (
    openStart !== null &&
    openStart > Date.now() &&
    entries.some(
      ({ entryType, timestamp }) => entryType === 'clock_in' && Date.parse(timestamp) === openStart,
    )
  )
    return { refusal: { success: false, error: 'future_start_without_end' } };

  const withJob = await attachManualEntryJob(params, targetRole);
  if ('refusal' in withJob) return withJob;
  const normalizedEntries = withJob.entries;

  // Determine approval status
  const status = determineApprovalStatus(callerRole, targetUserId, input.callerId);
  // An employee's manual entry covers today only: own time of an earlier day
  // goes in as a Zeitkorrektur, whose reason the approver reads. The office
  // keeps entering earlier days for the people it manages.
  if (!canDoOfficeWork(callerRole) && entries.some((entry) => isBeforeBerlinToday(entry.timestamp))) {
    return { refusal: { success: false, error: 'past_day_needs_reason' } };
  }

  const otherOrgRefusal = await refuseOpenSessionElsewhere(
    admin,
    { userId: targetUserId, organizationId, day: targetDay },
    // An end later today closes the day but leaves the clock running now.
    openStart !== null || hasOpenSession(dayEntries),
  );
  if (otherOrgRefusal) return { refusal: otherOrgRefusal };
  return { entries: normalizedEntries, status };
}
