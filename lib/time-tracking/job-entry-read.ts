import { getLocalDayEnd, getLocalDayStart } from '@werkflow/domain/berlin';
import { getJobContext } from '@/lib/inventory/job-project-access';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, mapInWindows, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { loadApprovedCorrectionProjection } from '@/lib/time-corrections/approved-projection';
import { keepEffectiveFacts } from '@/lib/time-corrections/person-corrections';
import { applyApprovedTimeCorrections } from '@/lib/time-corrections/projection';
import type { TimeCorrectionApplicationProjection } from '@/lib/time-corrections/types';
import 'server-only';
import { jobIntervalEntries, jobTimePairs } from './activity-intervals';
import { getCanonicalTimeEntries } from './canonical-entries';
import { personDayKey } from './closed-period-dates';
import { type CorrectedJobDays, readCorrectedJobDays } from './corrected-job-days';
import { type GetTimeEntriesResult, type JobTimeParticipant, type TimeEntry, toTimeEntries } from './types';
import { windowReadEnd } from './work-sessions';
async function loadJobParticipants(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  isManager: boolean,
  entries: readonly TimeEntry[],
): Promise<JobTimeParticipant[] | null> {
  if (!isManager) return [];
  const participantUserIds = [...new Set(entries.map((entry) => entry.userId))];
  if (participantUserIds.length === 0) return [];

  const { data: participantProfiles, error: participantProfilesError } = await readInBatches(
    participantUserIds,
    (batch) =>
      admin
        .from('profiles')
        .select('id, first_name, last_name, email, avatar_path')
        .in('id', [...batch]),
  );

  if (participantProfilesError) {
    logError('Error fetching participant profiles for job time entries:', participantProfilesError);
    return null;
  }

  return participantProfiles.map((profile) => ({
    userId: profile.id,
    firstName: profile.first_name ?? null,
    lastName: profile.last_name ?? null,
    email: profile.email ?? null,
    avatarPath: profile.avatar_path ?? null,
  }));
}

/** Whose time a read returns, up to which instant. */
type JobReader = {
  organizationId: string;
  userId: string;
  isManager: boolean;
  projectionTime: string;
};

/** What one job's days need: the reader and the approved corrections, loaded once for all jobs. */
type JobReadScope = JobReader & {
  correctionApplications: readonly TimeCorrectionApplicationProjection[];
};

/**
 * One job's canonical entries, the legacy entries that start its work (a
 * clock-in or a break end), and the employee record each person of the read
 * holds now: the records whose correction facts count (`keepEffectiveFacts`).
 */
type JobSources = {
  jobId: string;
  canonicalEntries: TimeEntry[];
  legacyStarts: TimeEntry[];
  recordByUser: ReadonlyMap<string, string>;
};

/** The canonical entries and legacy starts of one job the caller may see; null when a read fails. */
async function readJobSources(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  reader: JobReader,
  jobId: string,
): Promise<JobSources | null> {
  const { organizationId, userId, isManager, projectionTime } = reader;
  let jobStartsQuery = admin
    .from('time_entries')
    .select('*')
    .eq('organization_id', organizationId)
    .in('entry_type', ['clock_in', 'break_end'])
    .eq('job_id', jobId)
    .neq('status', 'rejected');

  if (!isManager) {
    jobStartsQuery = jobStartsQuery.eq('user_id', userId);
  }

  const orderedJobStarts = jobStartsQuery.order('timestamp', { ascending: true }).order('id');
  const [canonicalResult, { data: jobStarts, error: jobStartsError }] = await Promise.all([
    getCanonicalTimeEntries({
      organizationId,
      from: '1970-01-01T00:00:00.000Z',
      to: projectionTime,
      userId: isManager ? undefined : userId,
      jobId,
      referenceTime: projectionTime,
    }),
    readCompleteRows((from, to) => orderedJobStarts.range(from, to), LIST_ROW_CAP),
  ]);
  if (!canonicalResult.success) return null;

  if (jobStartsError) {
    logError('Error fetching legacy starts for job:', jobStartsError);
    return null;
  }
  return {
    jobId,
    canonicalEntries: canonicalResult.entries,
    legacyStarts: toTimeEntries(jobStarts || []),
    recordByUser: canonicalResult.recordByUser,
  };
}

/** The whole local days of one or more jobs' legacy starts, with the people whose days it reads. */
type DaySpan = { start: number; end: number; userIds: Set<string>; jobs: JobSources[] };

/** The whole local days one job's legacy starts span. */
function jobDaySpan(job: JobSources): DaySpan {
  const timestamps = job.legacyStarts.map((entry) => new Date(entry.timestamp).getTime());
  return {
    start: getLocalDayStart(new Date(Math.min(...timestamps))).getTime(),
    end: getLocalDayEnd(new Date(Math.max(...timestamps))).getTime(),
    userIds: new Set(job.legacyStarts.map((entry) => entry.userId)),
    jobs: [job],
  };
}

/** The day spans of the jobs with legacy starts, merged where they overlap. */
function mergedDaySpans(jobs: readonly JobSources[]): DaySpan[] {
  const spans = jobs
    .filter((job) => job.legacyStarts.length > 0)
    .map(jobDaySpan)
    .sort((left, right) => left.start - right.start);
  const merged: DaySpan[] = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && span.start <= last.end) {
      last.end = Math.max(last.end, span.end);
      for (const userId of span.userIds) last.userIds.add(userId);
      last.jobs.push(...span.jobs);
    } else {
      merged.push(span);
    }
  }
  return merged;
}

/**
 * The whole days of the span's people that a start of the span's jobs sits
 * in, by person-day; the read's error otherwise.
 */
async function readSpanDayEntries(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  scope: JobReadScope,
  span: DaySpan,
) {
  const { organizationId } = scope;
  const targetDayKeys = new Set(span.jobs.flatMap((job) => job.legacyStarts.map(personDayKey)));
  // Every start above belongs to the organization. One user sits in one
  // batch, and a span holds whole days, so each user's day keeps its
  // timestamp order.
  const { data, error } = await readInBatches([...span.userIds], (batch) =>
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_entries')
          .select('*')
          .in('user_id', [...batch])
          .eq('organization_id', organizationId)
          .gte('timestamp', new Date(span.start).toISOString())
          .lte('timestamp', new Date(windowReadEnd(span.end)).toISOString())
          .neq('status', 'rejected')
          .order('timestamp', { ascending: true })
          .order('created_at', { ascending: true })
          .order('id')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (error) return { entriesByUserDay: null, error };

  const entriesByUserDay = new Map<string, TimeEntry[]>();
  for (const entry of toTimeEntries(data)) {
    const key = personDayKey(entry);
    if (!targetDayKeys.has(key)) continue;
    const existing = entriesByUserDay.get(key);
    if (existing) {
      existing.push(entry);
    } else {
      entriesByUserDay.set(key, [entry]);
    }
  }
  return { entriesByUserDay, error: null };
}

/**
 * The person-days each job of a span sees, by job id; null when a read fails.
 * A merged span is read once for all its jobs. When that read exceeds the
 * row bound, each job reads its own span instead, as a single-job read does,
 * so merging never fails a read that per-job reads complete.
 */
async function readSpanJobDays(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  scope: JobReadScope,
  span: DaySpan,
): Promise<Array<[string, ReadonlyMap<string, TimeEntry[]>]> | null> {
  const merged = await readSpanDayEntries(admin, scope, span);
  const reads =
    merged.error?.code === 'row_overflow' && span.jobs.length > 1
      ? await mapInWindows(
          span.jobs,
          async (job) => ({ jobs: [job], read: await readSpanDayEntries(admin, scope, jobDaySpan(job)) }),
          ({ read }) => read.error !== null,
        )
      : [{ jobs: span.jobs, read: merged }];
  const daysByJob: Array<[string, ReadonlyMap<string, TimeEntry[]>]> = [];
  for (const { jobs, read } of reads) {
    if (!read.entriesByUserDay) {
      logError('Error fetching session-aware time entries for job:', read.error);
      return null;
    }
    for (const job of jobs) daysByJob.push([job.jobId, read.entriesByUserDay]);
  }
  return daysByJob;
}

/**
 * One job's corrected entries the caller may see. On a day that a correction
 * touches (`correctedDays`), the job's time comes from the whole day, as start
 * and end pairs. Elsewhere: its canonical entries and, on each
 * day that one of its own starts names, each start of the job with the event
 * that ends it, whatever job that event names (`jobIntervalEntries`). The
 * days are paired after the approved corrections, so a corrected end still
 * closes the job's time.
 */
function jobTimeEntries(
  scope: JobReadScope,
  job: JobSources,
  entriesByUserDay: ReadonlyMap<string, TimeEntry[]>,
  correctedDays: CorrectedJobDays,
): TimeEntry[] {
  const ownDays = jobDays(job, scope.correctionApplications);
  const now = new Date(scope.projectionTime);
  const project = (entries: readonly TimeEntry[]): TimeEntry[] =>
    applyApprovedTimeCorrections(entries, scope.correctionApplications, scope.organizationId);
  const isReadWhole = (entry: TimeEntry): boolean => {
    const day = correctedDays.get(personDayKey(entry));
    return day !== undefined && (!entry.canonicalSegmentId || day.segmentIds.has(entry.canonicalSegmentId));
  };
  const jobEntries = new Map(
    project(job.canonicalEntries)
      .filter((entry) => entry.jobId === job.jobId && !isReadWhole(entry))
      .map((entry) => [entry.id, entry]),
  );
  for (const [dayKey, { entries, runningIds, startedOn }] of correctedDays) {
    if (![dayKey, ...startedOn].some((key) => ownDays.has(key))) continue;
    for (const entry of jobTimePairs(entries, job.jobId, now, runningIds)) jobEntries.set(entry.id, entry);
  }
  const jobDayKeys = new Set(job.legacyStarts.map(personDayKey));
  for (const [dayKey, dayEntries] of entriesByUserDay) {
    if (!jobDayKeys.has(dayKey) || correctedDays.has(dayKey)) continue;
    // The projection adds every correction's facts; the pairing takes this day's.
    const day = project(dayEntries).filter((entry) => personDayKey(entry) === dayKey);
    for (const entry of jobIntervalEntries(day, job.jobId, now)) {
      jobEntries.set(entry.id, entry);
    }
  }

  return [...jobEntries.values()]
    .filter((entry) => scope.isManager || entry.userId === scope.userId)
    .sort((a, b) => {
      const timestampDiff = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
      if (timestampDiff !== 0) return timestampDiff;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
}

/** The people's days on which the job has recorded or corrected time. */
function jobDays(
  { jobId, canonicalEntries, legacyStarts }: JobSources,
  corrections: JobReadScope['correctionApplications'],
): Set<string> {
  const facts = applyApprovedTimeCorrections([], corrections, '').filter((fact) => fact.jobId === jobId);
  return new Set([...canonicalEntries, ...legacyStarts, ...facts].map(personDayKey));
}

/**
 * The corrected time entries of each job the caller may see, in job order;
 * null when a read fails. The caller authorized the jobs. The approved
 * corrections and the jobs' sources need only the reader, so they are read
 * together; the corrections and the jobs' days are read once for all jobs.
 */
async function readJobsTimeEntries(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  reader: JobReader,
  jobIds: readonly string[],
): Promise<Array<{ jobId: string; entries: TimeEntry[] }> | null> {
  const [applications, sources] = await Promise.all([
    loadApprovedCorrectionProjection(admin, {
      jobIds,
      organizationId: reader.organizationId,
      from: '1970-01-01T00:00:00.000Z',
      to: reader.projectionTime,
      ...(reader.isManager ? {} : { userIds: [reader.userId] }),
    }),
    mapInWindows(
      jobIds,
      (jobId) => readJobSources(admin, reader, jobId),
      (source) => source === null,
    ),
  ]);
  const jobs = sources.flatMap((source) => (source ? [source] : []));
  if (jobs.length !== jobIds.length) return null;
  // Only the correction facts of each person's effective employee record count.
  const recordByUser = jobs[0]?.recordByUser ?? new Map<string, string>();
  const correctionApplications = keepEffectiveFacts(applications, recordByUser);
  const scope: JobReadScope = { ...reader, correctionApplications };
  const [spanDays, correctedDays] = await Promise.all([
    mapInWindows(
      mergedDaySpans(jobs),
      (span) => readSpanJobDays(admin, scope, span),
      (result) => result === null,
    ),
    readCorrectedJobDays(
      admin,
      {
        organizationId: scope.organizationId,
        projectionTime: scope.projectionTime,
        applications: correctionApplications,
        recordByUser,
      },
      new Set(jobs.flatMap((job) => [...jobDays(job, correctionApplications)])),
    ),
  ]);
  if (!correctedDays || spanDays.some((result) => result === null)) return null;
  const daysByJob = new Map(spanDays.flatMap((result) => result ?? []));
  return jobs.map((job) => ({
    jobId: job.jobId,
    entries: jobTimeEntries(scope, job, daysByJob.get(job.jobId) ?? new Map(), correctedDays),
  }));
}

/**
 * The entries of each job up to now, with the approved corrections and the days read once for all of
 * them; null when a read fails. Reads without authorization: the caller has established the jobs'
 * organization and that the reader may see everyone's time, or names the one person in `onlyUserId`.
 */
export async function readCorrectedJobTime(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  scope: { organizationId: string; jobIds: readonly string[]; onlyUserId: string | null },
): Promise<Array<{ jobId: string; entries: TimeEntry[] }> | null> {
  const { organizationId, jobIds, onlyUserId } = scope;
  if (jobIds.length === 0) return [];
  return readJobsTimeEntries(
    admin,
    {
      organizationId,
      userId: onlyUserId ?? '',
      isManager: onlyUserId === null,
      projectionTime: new Date().toISOString(),
    },
    jobIds,
  );
}

/** Establishes job access before reading its time entries. */
export async function readTimeEntriesForJob(
  context: ActionContext,
  jobId: string,
): Promise<GetTimeEntriesResult> {
  try {
    const access = await getJobContext(context, jobId);
    if (!access.success) return access;
    return readJobTimeEntriesFor(context, { id: access.job.id, organization_id: context.orgId });
  } catch (error) {
    logError('Unexpected error in getTimeEntriesForJob:', error);
    return { success: false, error: 'unexpected_error' };
  }
}

/**
 * Reads without authorization: the caller has established membership, the job's
 * organization and the assignment. Both entry points pass their established job.
 */
export async function readJobTimeEntriesFor(
  context: ActionContext,
  job: { id: string; organization_id: string },
): Promise<GetTimeEntriesResult> {
  try {
    const admin = createSupabaseAdminClient();
    const isManager = context.isManagerOrAbove;
    const jobs = await readCorrectedJobTime(admin, {
      organizationId: job.organization_id,
      jobIds: [job.id],
      onlyUserId: isManager ? null : context.userId,
    });
    const entries = jobs?.[0]?.entries;
    if (!entries) return { success: false, error: 'fetch_failed' };
    const participants = await loadJobParticipants(admin, isManager, entries);
    if (!participants) return { success: false, error: 'fetch_failed' };
    return { success: true, entries, participants };
  } catch (error) {
    logError('Unexpected error in getTimeEntriesForJob:', error);
    return { success: false, error: 'unexpected_error' };
  }
}
