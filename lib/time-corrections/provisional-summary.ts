import {
  addLocalDays,
  formatBerlinLocalDate,
  getLocalDayEnd,
  getLocalDayStart,
} from '@werkflow/domain/berlin';
import { correctionDayOwner } from './timeline-validation';
import { recordedActivityByDay } from '@/lib/time-accounts/calculation';
import { buildLegacyIntervals } from '@/lib/time-accounts/legacy-intervals';
import { compareTimeEntries } from '@/lib/time-tracking/entry-order';
import type { TimeActivityInterval } from '@/lib/time-accounts/types';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { applyApprovedTimeCorrections } from './projection';
import type { RecordedTime } from './recorded-time';
import type {
  TimeCorrectionApplicationProjection,
  TimeCorrectionFact,
  TimeCorrectionRequest,
  TimeCorrectionSnapshot,
  TimeCorrectionSource,
} from './types';

/** Consecutive Berlin days (`YYYY-MM-DD`), both ends inclusive. */
type ChangedDayRun = { first: string; last: string };

/**
 * The time of one person that waits for a decision, in sum: the pending
 * corrections and the pending manual submissions, their days, and the
 * person's approved minutes around those days, as they stand and with
 * everything that waits approved.
 */
export type ProvisionalTimeSummary = {
  /** Pending corrections. */
  count: number;
  /** Pending manual submissions („Nachträge“). */
  submissionCount: number;
  beforeMinutes: number;
  proposedMinutes: number;
  /** The Berlin days the pending corrections change, in order; a longer run than a week as one run. */
  days: (string | ChangedDayRun)[];
};

/**
 * The longest interval named day by day. A proposal stays open over midnight
 * for at most 24 hours, so only a legacy interval runs longer, and the
 * summary's work stays bounded by the stored facts, not the days between them.
 */
const LISTED_DAYS = 7;

/**
 * The subject's facts of a snapshot, in time order. A reassignment keeps two
 * people's facts in one snapshot; the summary of one person counts only theirs.
 */
function subjectFacts(snapshot: TimeCorrectionSnapshot, subjectUserId: string): TimeCorrectionFact[] {
  return snapshot.facts
    .filter((fact) => fact.userId === subjectUserId)
    .sort((left, right) => left.timestamp.localeCompare(right.timestamp));
}

/**
 * The Berlin days a snapshot touches, as runs: each fact's day, and every day
 * an open interval spans from its start to its close. An unsplit legacy
 * interval across several midnights touches the days between them too.
 */
function ownerRuns(facts: readonly Pick<TimeEntry, 'entryType' | 'timestamp'>[]): ChangedDayRun[] {
  const runs: ChangedDayRun[] = [];
  let openDay: string | null = null;
  for (const fact of facts) {
    const day = formatBerlinLocalDate(correctionDayOwner(fact));
    runs.push({ first: openDay !== null && openDay < day ? openDay : day, last: day });
    openDay = fact.entryType === 'clock_out' ? null : day;
  }
  return runs;
}

/** The days of the runs, once each and in order: a run of up to a week day by day, a longer one whole. */
function changedDays(runs: readonly ChangedDayRun[]): (string | ChangedDayRun)[] {
  const days = new Set<string>();
  const longRuns: ChangedDayRun[] = [];
  for (const run of [...runs].sort((left, right) => left.first.localeCompare(right.first))) {
    if (addLocalDays(run.first, LISTED_DAYS) > run.last) {
      for (let day = run.first; day <= run.last; day = addLocalDays(day, 1)) days.add(day);
      continue;
    }
    const previous = longRuns.at(-1);
    if (!previous || run.first > previous.last) longRuns.push({ ...run });
    else if (run.last > previous.last) previous.last = run.last;
  }
  const listed = [...days].filter((day) => !longRuns.some((run) => run.first <= day && day <= run.last));
  const firstDay = (entry: string | ChangedDayRun) => (typeof entry === 'string' ? entry : entry.first);
  return [...listed, ...longRuns].sort((left, right) => firstDay(left).localeCompare(firstDay(right)));
}

/** One person's time that waits, and the time already recorded around it (`readPendingTime`). */
export type PendingTime = {
  organizationId: string;
  userId: string;
  corrections: readonly (Pick<TimeCorrectionRequest, 'id' | 'revision'> & {
    sources: readonly TimeCorrectionSource[];
  })[];
  /** Each submission's entries, which `recorded` holds too. */
  submissions: readonly (readonly TimeEntry[])[];
  recorded: Pick<RecordedTime, 'entries' | 'applications'>;
};

/**
 * The corrections that wait, as if they were approved. One whose source another correction replaces is
 * left out: only one of them can be approved.
 */
function withPendingApproved({ corrections, recorded }: PendingTime): TimeCorrectionApplicationProjection[] {
  const applications = [...recorded.applications];
  const replaced = new Set(applications.flatMap((application) => application.sources.map(({ id }) => id)));
  for (const { id, revision, sources } of corrections) {
    if (sources.some((source) => replaced.has(source.id))) continue;
    for (const source of sources) replaced.add(source.id);
    applications.push({
      applicationId: id,
      requestId: id,
      appliedAt: revision.createdAt,
      appliedBy: '',
      sourceFingerprint: '',
      snapshot: revision.proposedSnapshot,
      sources: [...sources],
    });
  }
  return applications;
}

/**
 * The work in the intervals, rounded as the Zeitkonto rounds it. The days between the first and the last
 * day of an interval are whole minutes, so they are added at once: an older interval can span years.
 */
function workMinutes(intervals: readonly TimeActivityInterval[]): number {
  let minutesBetween = 0;
  const work = intervals.filter(({ activityKind }) => activityKind !== 'break');
  const atEnds = work.flatMap((interval) => {
    const firstDayEnd = getLocalDayEnd(new Date(interval.startedAt)).getTime() + 1;
    const lastDayStart = getLocalDayStart(new Date(interval.endedAt)).getTime();
    if (lastDayStart <= firstDayEnd) return [interval];
    minutesBetween += (lastDayStart - firstDayEnd) / 60_000;
    return [
      { ...interval, endedAt: new Date(firstDayEnd).toISOString() },
      { ...interval, startedAt: new Date(lastDayStart).toISOString() },
    ].filter(({ startedAt, endedAt }) => Date.parse(startedAt) < Date.parse(endedAt));
  });
  return recordedActivityByDay(atEnds).reduce(
    (total, { sourceMinutes }) => total + sourceMinutes,
    minutesBetween,
  );
}

/**
 * The sum of one person's pending time. A correction holds only its own part of a shift, whose end may
 * be the start of the next one, and an entry by hand may close or open recorded time. So the recorded
 * time is counted twice as a whole, as the Zeitkonto counts it: as it stands, and with everything that
 * waits approved.
 */
export function summarizePendingTime(pending: PendingTime): ProvisionalTimeSummary {
  const { organizationId, userId, corrections, submissions, recorded } = pending;
  const minutesOf = (
    entries: readonly TimeEntry[],
    applications: readonly TimeCorrectionApplicationProjection[],
  ): number => {
    const counted = applyApprovedTimeCorrections(entries, applications, organizationId).filter(
      (entry) => entry.userId === userId,
    );
    return workMinutes(buildLegacyIntervals(counted, ''));
  };
  const submitted = new Set(submissions.flat().map(({ id }) => id));
  const runs = [
    ...corrections.flatMap(({ revision }) => [
      ...ownerRuns(subjectFacts(revision.beforeSnapshot, userId)),
      ...ownerRuns(subjectFacts(revision.proposedSnapshot, userId)),
    ]),
    ...submissions.flatMap((entries) => ownerRuns(entries.toSorted(compareTimeEntries))),
  ];
  return {
    count: corrections.length,
    submissionCount: submissions.length,
    beforeMinutes: minutesOf(recorded.entries, recorded.applications),
    proposedMinutes: minutesOf(
      recorded.entries.map((entry) => (submitted.has(entry.id) ? { ...entry, status: 'approved' } : entry)),
      withPendingApproved(pending),
    ),
    days: changedDays(runs),
  };
}
