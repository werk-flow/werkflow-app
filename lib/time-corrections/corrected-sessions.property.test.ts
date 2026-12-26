import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { addLocalDays, formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import {
  LIVE_RECORD,
  LIVE_USER,
  type LiveTime,
  weekSeconds,
} from '@/lib/testing/fixtures/live-session-corrections';
import { PERIOD_ORGANIZATION } from '@/lib/testing/fixtures/period-preparation-world';
import {
  JOB,
  liveTimeArbitrary,
  liveTimeWindowArbitrary,
  withAddedBreaks,
} from '@/lib/testing/fixtures/live-time-arbitraries';
import type { TimeSegmentFact } from '@/lib/time-tracking/segments';
import { calculateBreakSessions, calculateWorkSessions } from '@/lib/time-tracking/work-sessions';
import { readCorrectedSessions } from './corrected-sessions';

// docs/features/time-tracking.md, "Time accounts": a reader that counts live time by segment counts
// the same work and break as the week. The sessions a correction touches are read whole and
// corrected, with the others that have time on their days or on a day of a correction's fact; every
// other session keeps its segments.

const row = { created_at: '2026-01-01T00:00:00+00:00', updated_at: '2026-01-01T00:00:00+00:00' };

function read(time: LiveTime, days: { start: string; endExclusive: string }) {
  const to = new Date(berlinMidnightMs(days.endExclusive));
  return readCorrectedSessions({
    segments: time.segments.map((segment) => ({ row, segment })),
    olderEntries: time.older ?? [],
    handOvers: [],
    applications: time.applications,
    organizationId: PERIOD_ORGANIZATION,
    userByEmployee: new Map([[LIVE_RECORD, LIVE_USER]]),
    window: { from: new Date(berlinMidnightMs(days.start)), to, now: to },
  });
}

/** Seconds of the segments of one kind of time inside the days. */
function segmentSeconds(
  segments: readonly TimeSegmentFact[],
  days: { start: string; endExclusive: string },
  isRest: boolean,
): number {
  const [from, to] = [berlinMidnightMs(days.start), berlinMidnightMs(days.endExclusive)];
  return segments
    .filter(({ kind }) => (kind === 'break') === isRest)
    .reduce((sum, { startedAt, endedAt }) => {
      const start = Math.max(from, Date.parse(startedAt));
      return sum + Math.max(0, Math.min(to, endedAt === null ? to : Date.parse(endedAt)) - start) / 1000;
    }, 0);
}

const sessionSeconds = (sessions: readonly { durationMinutes: number | null }[]) =>
  sessions.reduce((sum, { durationMinutes }) => sum + Math.round((durationMinutes ?? 0) * 60), 0);

const edited = withAddedBreaks(liveTimeArbitrary({ minLength: 0, maxLength: 3 }, 'older time'), [JOB]);

/** The Berlin days with time of the stretch; an end at midnight closes the day before. */
function daysOf(startedAt: string, endedAt: string | null): string[] {
  const last = formatBerlinLocalDate(new Date(Date.parse(endedAt ?? startedAt) - (endedAt ? 1 : 0)));
  const days: string[] = [];
  for (let day = formatBerlinLocalDate(startedAt); day <= last; day = addLocalDays(day, 1)) days.push(day);
  return days;
}

test('corrected sessions and untouched segments together are the work and break of the week', () => {
  fc.assert(
    fc.property(edited, liveTimeWindowArbitrary, (time, days) => {
      const { entries, uncorrected } = read(time, days);
      const untouched = uncorrected.map(({ segment }) => segment);
      expect({
        work: sessionSeconds(calculateWorkSessions(entries)) + segmentSeconds(untouched, days, false),
        rest: sessionSeconds(calculateBreakSessions(entries)) + segmentSeconds(untouched, days, true),
      }).toEqual(weekSeconds(time, days));
    }),
  );
});

test('only sessions with time on a day of a corrected one or of a fact become entries, and each kept entry names its segment', () => {
  fc.assert(
    fc.property(edited, liveTimeWindowArbitrary, (time, window) => {
      const correctedIds = new Set(
        time.applications.flatMap(({ sources }) =>
          sources.flatMap(({ kind, id }) => (kind === 'canonical_segment' ? [id] : [])),
        ),
      );
      const sessionsWhere = (matches: (segment: TimeSegmentFact) => boolean) =>
        new Set(time.segments.filter(matches).map(({ sessionId }) => sessionId));
      const corrected = sessionsWhere(({ id }) => correctedIds.has(id));
      const days = new Set([
        ...time.segments
          .filter(({ sessionId }) => corrected.has(sessionId))
          .flatMap(({ startedAt, endedAt }) => daysOf(startedAt, endedAt)),
        ...time.applications.flatMap(({ snapshot }) =>
          snapshot.facts.map(({ timestamp, entryType }) => {
            const ends = entryType === 'clock_out' || entryType === 'break_end';
            return formatBerlinLocalDate(new Date(Date.parse(timestamp) - (ends ? 1 : 0)));
          }),
        ),
      ]);
      const touched = sessionsWhere(({ startedAt, endedAt }) =>
        daysOf(startedAt, endedAt).some((day) => days.has(day)),
      );
      const { entries, uncorrected } = read(time, window);
      expect(uncorrected.map(({ segment }) => segment)).toEqual(
        time.segments.filter(({ sessionId }) => !touched.has(sessionId)),
      );
      for (const { canonicalSegmentId, activitySelection } of entries) {
        if (!canonicalSegmentId) continue;
        const segment = time.segments.find(({ id }) => id === canonicalSegmentId);
        expect(correctedIds.has(canonicalSegmentId)).toBe(false);
        expect(touched.has(segment?.sessionId ?? '')).toBe(true);
        expect(segment).toMatchObject(activitySelection ?? { kind: 'missing' });
      }
    }),
  );
});
