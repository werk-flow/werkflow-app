import 'server-only';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { type CanonicalSegment, projectedTransitionEntries } from '@/lib/time-tracking/canonical-entries';
import { toTimeActivitySelection } from '@/lib/time-tracking/segments';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { correctedEntriesInWindow } from './projection';
import type { TimeCorrectionApplicationProjection } from './types';

/** A person's Berlin day. */
const personDay = (userId: string | undefined, timestamp: string): string =>
  `${userId}:${formatBerlinLocalDate(timestamp)}`;

/**
 * Live sessions with approved corrections as clock entries, for a reader that counts live time by
 * segment. A corrected segment stores only its own boundaries: work before a break is one clock-in,
 * and the break that follows ends it. So a session with a corrected segment is read whole: all its
 * segments become the entries the week shows, the corrections replace those of the corrected ones,
 * and each corrected boundary meets its neighbours. The person's other sessions that start on a day
 * of a corrected one are read the same way: a corrected break runs on to their clock-in. Every kept
 * entry names its segment (`canonicalSegmentId`) and carries the segment's activity with its details.
 *
 * `entries` holds these sessions, the older entries and the correction facts in one time order. An
 * end at the window's first midnight is among them, since a break end there starts work; other times
 * at the window's end are not. `uncorrected` holds the segments of all other sessions, unchanged.
 * `handOvers` are the clock-outs the clock wrote for older time that was still open when the person
 * went on or ended with live capture. One counts here on a day of a corrected session when older time
 * was recorded on that day; every other one is left out.
 * `segments` must reach over whole days of the window: a part left out leaves its session open.
 */
export function readCorrectedSessions<Segment extends CanonicalSegment>(input: {
  segments: readonly Segment[];
  olderEntries: readonly TimeEntry[];
  handOvers: readonly TimeEntry[];
  applications: readonly TimeCorrectionApplicationProjection[];
  organizationId: string;
  userByEmployee: ReadonlyMap<string, string>;
  window: { from: Date; to: Date; now: Date };
}): { entries: TimeEntry[]; uncorrected: Segment[] } {
  const { segments, olderEntries, window } = input;
  // A fact keeps the login it was filed for; the person may have lost it since. The record still names them.
  const applications = input.applications.map((application) => ({
    ...application,
    snapshot: {
      ...application.snapshot,
      facts: application.snapshot.facts.map((fact) => ({
        ...fact,
        userId: input.userByEmployee.get(fact.employeeRecordId) ?? fact.userId,
      })),
    },
  }));
  const startDay = ({ employeeRecordId, startedAt }: CanonicalSegment['segment']) =>
    personDay(input.userByEmployee.get(employeeRecordId), startedAt);
  const correctedSegmentIds = new Set(
    applications.flatMap(({ sources }) =>
      sources.flatMap(({ kind, id }) => (kind === 'canonical_segment' ? [id] : [])),
    ),
  );
  const correctedSessionIds = new Set(
    segments.flatMap(({ segment }) => (correctedSegmentIds.has(segment.id) ? [segment.sessionId] : [])),
  );
  const correctedDays = new Set(
    segments.flatMap(({ segment }) =>
      correctedSessionIds.has(segment.sessionId) ? [startDay(segment)] : [],
    ),
  );
  const readWholeIds = new Set(
    segments.flatMap(({ segment }) => (correctedDays.has(startDay(segment)) ? [segment.sessionId] : [])),
  );
  const { corrected = [], uncorrected = [] } = Object.groupBy(segments, ({ segment }) =>
    readWholeIds.has(segment.sessionId) ? 'corrected' : 'uncorrected',
  );
  const activityBySegment = new Map(
    corrected.map(({ segment }) => [segment.id, toTimeActivitySelection(segment)]),
  );
  const live = projectedTransitionEntries(corrected, input.userByEmployee, window).map((entry) => ({
    ...entry,
    activitySelection: activityBySegment.get(entry.canonicalSegmentId ?? ''),
  }));
  const olderDays = new Set(olderEntries.map(({ userId, timestamp }) => personDay(userId, timestamp)));
  const handOvers = input.handOvers.filter(({ userId, timestamp }) => {
    const day = personDay(userId, timestamp);
    return correctedDays.has(day) && olderDays.has(day);
  });
  const entries = correctedEntriesInWindow(
    [...olderEntries, ...handOvers, ...live],
    applications,
    input.organizationId,
    { fromMs: window.from.getTime() - 1, toMs: window.to.getTime() - 1 },
  );
  return { entries, uncorrected };
}
