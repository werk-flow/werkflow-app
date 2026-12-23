import {
  formatBerlinLocalDateTime,
  resolveBerlinWallTime,
  resolveCorrectedWallTime,
  resolveWallTimeAtOffsetOf,
} from '@werkflow/domain/berlin';
import type { TimeCorrectionKind } from '@/lib/time-corrections/types';
import type { TimeEntry, TimeSegmentKind } from '@/lib/time-tracking/types';

/** The time fields of a correction as they show: Berlin wall times, `YYYY-MM-DDTHH:MM`, '' while unset. */
export type TimeCorrectionTimes = { startAt: string; splitAt: string; endAt: string };

const MISSING_TIME_MESSAGE = 'Bitte gib Datum und Uhrzeit an.';

/** The times the dialog opens with: the recorded time, then split and end one hour later on the clock. */
export function initialCorrectionTimes(recordedAt: string): TimeCorrectionTimes {
  const startAt = formatBerlinLocalDateTime(recordedAt);
  const hourLater = new Date(Date.parse(`${startAt}:00Z`) + 60 * 60_000).toISOString().slice(0, 16);
  const later = resolveBerlinWallTime(hourLater)?.localDateTime ?? '';
  return { startAt, splitAt: later, endAt: later };
}

/** The instants the fields mean; null for a field that names no time. Only the start is a recorded time. */
function resolveCorrectionTimes(
  recordedAt: string,
  times: TimeCorrectionTimes,
): Record<keyof TimeCorrectionTimes, Date | null> {
  return {
    startAt: resolveCorrectedWallTime(times.startAt, recordedAt),
    splitAt: resolveWallTimeAtOffsetOf(times.splitAt, recordedAt),
    endAt: resolveWallTimeAtOffsetOf(times.endAt, recordedAt),
  };
}

/**
 * The time fields a correction of an entry shows must be complete and in
 * order (start, split, end); a deletion has none.
 */
export function validateTimeCorrectionTimes(
  kind: TimeCorrectionKind,
  recordedAt: string,
  times: TimeCorrectionTimes,
): { startAt?: string | undefined; splitAt?: string | undefined; endAt?: string | undefined } {
  if (kind === 'delete') return {};
  const { startAt, splitAt, endAt } = resolveCorrectionTimes(recordedAt, times);
  const startError = startAt ? undefined : MISSING_TIME_MESSAGE;
  if (kind !== 'split') return { startAt: startError };
  if (!startAt || !splitAt || !endAt) {
    return {
      startAt: startError,
      splitAt: splitAt ? undefined : MISSING_TIME_MESSAGE,
      endAt: endAt ? undefined : MISSING_TIME_MESSAGE,
    };
  }
  if (!(startAt < splitAt && splitAt < endAt)) {
    return { splitAt: 'Die Trennzeit muss zwischen Beginn und Ende liegen.' };
  }
  return {};
}

type TimeCorrectionProposedFactsInput = TimeCorrectionTimes & {
  kind: TimeCorrectionKind;
  entry: TimeEntry;
  /** The person the proposed facts belong to after the correction. */
  baseEmployeeRecordId: string;
  /** A job id, or 'none' for time without a job. */
  jobId: string;
  activityKind: TimeSegmentKind;
};

type TimeCorrectionProposedFact = {
  factId: string;
  employeeRecordId: string;
  entryType: TimeEntry['entryType'];
  timestamp: string;
  jobId: string | null;
  activityKind: TimeSegmentKind;
};

// The clock facts a correction of an entry proposes: two adjoining pairs for
// a split, one changed fact for any other change, and none for a deletion.
// Added time carries a timeline instead (lib/time-corrections/timeline.ts).
export function buildTimeCorrectionProposedFacts({
  kind,
  entry,
  baseEmployeeRecordId,
  jobId,
  activityKind,
  ...times
}: TimeCorrectionProposedFactsInput): TimeCorrectionProposedFact[] {
  if (kind === 'delete') return [];
  const instants = resolveCorrectionTimes(entry.timestamp, times);
  const makeFact = (
    factId: string,
    entryType: TimeEntry['entryType'],
    field: keyof TimeCorrectionTimes,
  ): TimeCorrectionProposedFact => {
    const instant = instants[field];
    if (!instant) throw new Error('unvalidated_correction_time');
    return {
      factId,
      employeeRecordId: baseEmployeeRecordId,
      entryType,
      timestamp: instant.toISOString(),
      jobId: kind === 'split' ? entry.jobId : jobId === 'none' ? null : jobId,
      activityKind: kind === 'split' ? (entry.activityKind ?? 'work') : activityKind,
    };
  };
  return kind === 'split'
    ? [
        makeFact('first-start', 'clock_in', 'startAt'),
        makeFact('first-end', 'clock_out', 'splitAt'),
        makeFact('second-start', 'clock_in', 'splitAt'),
        makeFact('second-end', 'clock_out', 'endAt'),
      ]
    : [makeFact('changed', entry.entryType, 'startAt')];
}
