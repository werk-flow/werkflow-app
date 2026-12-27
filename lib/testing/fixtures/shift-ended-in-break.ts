import { MINUTE_MS } from '@/lib/testing/time-correction-arbitraries';
import { buildLegacyIntervals } from '@/lib/time-accounts/legacy-intervals';
import { createSegmentCorrectionSnapshot } from '@/lib/time-corrections/segment-snapshot';
import { correctionFactToEntry, type TimeCorrectionFact } from '@/lib/time-corrections/types';
import { createActivitySelection, type TimeSegmentFact } from '@/lib/time-tracking/segments';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { calculateBreakSessions, calculateWorkSessions } from '@/lib/time-tracking/work-sessions';

/** A live-captured segment with the correction facts its boundaries read as. */
type CapturedSegment = { segment: TimeSegmentFact; facts: TimeCorrectionFact[] };

/** A live-captured shift that ended in a break: its work, and the break it was clocked out of. */
export function shiftEndedInBreak(
  start: number,
  breakStart: number,
  end: number,
): { work: CapturedSegment; pause: CapturedSegment } {
  const segment = (kind: 'work' | 'break', from: number, to: number): TimeSegmentFact => ({
    ...(kind === 'work' ? createActivitySelection('work') : createActivitySelection('break')),
    id: `segment-${kind}`,
    sessionId: 'session',
    organizationId: 'org',
    employeeRecordId: 'person-record',
    startedAt: new Date(from).toISOString(),
    endedAt: new Date(to).toISOString(),
  });
  const session = [segment('work', start, breakStart), segment('break', breakStart, end)] as const;
  const captured = (piece: TimeSegmentFact): CapturedSegment => ({
    segment: piece,
    facts: createSegmentCorrectionSnapshot(piece, session, 'person').facts,
  });
  return { work: captured(session[0]), pause: captured(session[1]) };
}

export type CountedMinutes = { work: number; rest: number };

/** Approved facts as the entries every view reads. */
export function approvedEntriesOf(facts: readonly TimeCorrectionFact[]): TimeEntry[] {
  return facts.map((fact) =>
    correctionFactToEntry(fact, {
      applicationId: 'application',
      appliedAt: '2026-01-01T00:00:00.000Z',
      appliedBy: 'office',
      sourceFingerprint: 'version',
    }),
  );
}

/**
 * Work and break minutes of approved facts as the two real readers count them: the weekly view by
 * the order of the clock facts, the Zeitkonto by the activity each fact carries.
 */
export function readerMinutes(facts: readonly TimeCorrectionFact[]): {
  weeklyView: CountedMinutes;
  timeAccount: CountedMinutes;
} {
  const entries = approvedEntriesOf(facts);
  const intervals = buildLegacyIntervals(entries, 'person-record');
  const sessionMinutes = (sessions: readonly { durationMinutes: number | null }[]) =>
    sessions.reduce((sum, { durationMinutes }) => sum + (durationMinutes ?? 0), 0);
  const intervalMinutes = (onBreak: boolean) =>
    intervals
      .filter(({ activityKind }) => (activityKind === 'break') === onBreak)
      .reduce(
        (sum, { startedAt, endedAt }) => sum + (Date.parse(endedAt) - Date.parse(startedAt)) / MINUTE_MS,
        0,
      );
  return {
    weeklyView: {
      work: sessionMinutes(calculateWorkSessions(entries)),
      rest: sessionMinutes(calculateBreakSessions(entries)),
    },
    timeAccount: { work: intervalMinutes(false), rest: intervalMinutes(true) },
  };
}
