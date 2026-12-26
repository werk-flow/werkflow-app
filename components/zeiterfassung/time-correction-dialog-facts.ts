import {
  formatBerlinLocalDateTime,
  resolveBerlinWallTime,
  resolveCorrectedWallTime,
  resolveWallTimeAtOffsetOf,
} from '@werkflow/domain/berlin';
import { recordedTypeOf } from '@/lib/time-corrections/entry-source';
import { canSplitAt } from '@/lib/time-corrections/shift-end';
import type { TimeCorrectionKind } from '@/lib/time-corrections/types';
import type { TimeEntry, TimeSegmentKind } from '@/lib/time-tracking/types';

/** The time fields of a correction as they show: Berlin wall times, `YYYY-MM-DDTHH:MM`, '' while unset. */
export type TimeCorrectionTimes = { startAt: string; splitAt: string; endAt: string };

const MISSING_TIME_MESSAGE = 'Bitte gib Datum und Uhrzeit an.';

// Cut elapsed time to a minute before formatting, so a repeated hour keeps its occurrence.
function splitMinute(start: string, end: string): Date {
  const midpoint = new Date((Date.parse(start) + Date.parse(end)) / 2);
  midpoint.setUTCSeconds(0, 0);
  return midpoint;
}

/** A closed activity splits at its midpoint. Without an end keep the editable clock defaults. */
export function initialCorrectionTimes(recordedAt: string, recordedEnd?: string): TimeCorrectionTimes {
  const startAt = formatBerlinLocalDateTime(recordedAt);
  if (recordedEnd) {
    return {
      startAt,
      splitAt: formatBerlinLocalDateTime(splitMinute(recordedAt, recordedEnd)),
      endAt: formatBerlinLocalDateTime(recordedEnd),
    };
  }
  const hourLater = new Date(Date.parse(`${startAt}:00Z`) + 60 * 60_000).toISOString().slice(0, 16);
  const later = resolveBerlinWallTime(hourLater)?.localDateTime ?? '';
  return { startAt, splitAt: later, endAt: later };
}

/** The instants the fields mean; null for a field that names no time. */
function resolveCorrectionTimes(
  recordedAt: string,
  times: TimeCorrectionTimes,
  recordedEnd?: string,
): Record<keyof TimeCorrectionTimes, Date | null> {
  return {
    startAt: resolveCorrectedWallTime(times.startAt, recordedAt),
    splitAt: recordedEnd
      ? resolveCorrectedWallTime(times.splitAt, splitMinute(recordedAt, recordedEnd))
      : resolveWallTimeAtOffsetOf(times.splitAt, recordedAt),
    endAt: recordedEnd
      ? resolveCorrectedWallTime(times.endAt, recordedEnd)
      : resolveWallTimeAtOffsetOf(times.endAt, recordedAt),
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
  recordedEnd?: string,
): { startAt?: string | undefined; splitAt?: string | undefined; endAt?: string | undefined } {
  if (kind === 'delete') return {};
  const { startAt, splitAt, endAt } = resolveCorrectionTimes(recordedAt, times, recordedEnd);
  const startError = startAt ? undefined : MISSING_TIME_MESSAGE;
  if (kind !== 'split') return { startAt: startError };
  if (!startAt || !splitAt || !endAt) {
    return {
      startAt: startError,
      splitAt: splitAt ? undefined : MISSING_TIME_MESSAGE,
      endAt: endAt ? undefined : MISSING_TIME_MESSAGE,
    };
  }
  if (!canSplitAt(startAt, splitAt, endAt)) {
    return { splitAt: 'Die Trennzeit muss zwischen Beginn und Ende liegen.' };
  }
  return {};
}

type TimeCorrectionProposedFactsInput = TimeCorrectionTimes & {
  kind: TimeCorrectionKind;
  entry: TimeEntry;
  recordedEnd?: string | undefined;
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
  recordedEnd,
  baseEmployeeRecordId,
  jobId,
  activityKind,
  ...times
}: TimeCorrectionProposedFactsInput): TimeCorrectionProposedFact[] {
  if (kind === 'delete') return [];
  const instants = resolveCorrectionTimes(entry.timestamp, times, recordedEnd);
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
    : [makeFact('changed', recordedTypeOf(entry), 'startAt')];
}
