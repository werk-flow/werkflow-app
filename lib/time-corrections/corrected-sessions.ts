import 'server-only';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { type CanonicalSegment, projectedTransitionEntries } from '@/lib/time-tracking/canonical-entries';
import { personDayKey } from '@/lib/time-tracking/closed-period-dates';
import {
  readOnceStarted,
  splitSegmentAtLocalDayBoundaries,
  toTimeActivitySelection,
} from '@/lib/time-tracking/segments';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { correctedEntriesInWindow } from './projection';
import { correctionDayOwner } from './timeline-validation';
import type { TimeCorrectionApplicationProjection } from './types';

/** An entry of recorded time; `isHandOver` marks one the clock wrote to end older time (`handOvers`). */
export type RecordedEntry = TimeEntry & { readonly isHandOver?: boolean };

const dayOfPerson = (employeeRecordId: string, instant: Date | string): string =>
  `${employeeRecordId}:${formatBerlinLocalDate(instant)}`;

/** The person and each Berlin day a segment has time on. */
function daysOfPerson({ segment }: CanonicalSegment, now: Date): string[] {
  const until = new Date(segment.endedAt ?? readOnceStarted(segment.startedAt, now));
  return splitSegmentAtLocalDayBoundaries(segment, new Date(0), until, until).map(({ startedAt }) =>
    dayOfPerson(segment.employeeRecordId, startedAt),
  );
}

type SessionsInput<Segment extends CanonicalSegment> = {
  segments: readonly Segment[];
  olderEntries: readonly TimeEntry[];
  handOvers: readonly TimeEntry[];
  applications: readonly TimeCorrectionApplicationProjection[];
  organizationId: string;
  userByEmployee: ReadonlyMap<string, string>;
  window: { from: Date; to: Date; now: Date };
};

/**
 * The segments as the entries the week shows, with the older entries and the corrections, in one
 * time order. Every kept entry names its segment (`canonicalSegmentId`) and carries the segment's
 * activity with its details. `handOvers` count on the days of the segments only (see
 * `readCorrectedSessions`).
 */
export function readSessionsWhole(input: SessionsInput<CanonicalSegment>): RecordedEntry[] {
  const { segments, applications, window } = input;
  const activityBySegment = new Map(
    segments.map(({ segment }) => [segment.id, toTimeActivitySelection(segment)]),
  );
  const live = projectedTransitionEntries(segments, input.userByEmployee, window).map((entry) => ({
    ...entry,
    activitySelection: activityBySegment.get(entry.canonicalSegmentId ?? ''),
  }));
  const liveDays = new Set(live.map(personDayKey));
  const handOvers = input.handOvers.flatMap((entry) =>
    liveDays.has(personDayKey(entry)) ? [{ ...entry, isHandOver: true }] : [],
  );
  return correctedEntriesInWindow(
    [...input.olderEntries, ...handOvers, ...live],
    applications,
    input.organizationId,
    { fromMs: window.from.getTime() - 1, toMs: window.to.getTime() - 1 },
  );
}

/**
 * Live sessions with approved corrections as clock entries, for a reader that counts live time by
 * segment. A corrected segment stores only its own boundaries: work before a break is one clock-in,
 * and the break that follows ends it. So a session with a corrected segment is read whole: all its
 * segments become the entries the week shows, the corrections replace those of the corrected ones,
 * and each corrected boundary meets its neighbours. The person's other sessions with time on a day
 * of a corrected one, or on a day of a correction's fact, are read the same way: a corrected break
 * runs on to their clock-in, and an added break names no segment but lies inside their work
 * (`readSessionsWhole`).
 *
 * `entries` holds these sessions, the older entries and the correction facts in one time order. An
 * end at the window's first midnight is among them, since a break end there starts work; other times
 * at the window's end are not. `uncorrected` holds the segments of all other sessions, unchanged.
 * `handOvers` are the entries the clock wrote to end older time that was still open when the person
 * went on or ended with live capture; an edit may have changed their type since. They count as
 * recorded on the days the sessions read whole touch, marked for the pairing, and are left out on
 * every other day.
 * `segments` must reach over whole days of the window: a part left out leaves its session open.
 */
export function readCorrectedSessions<Segment extends CanonicalSegment>(
  input: SessionsInput<Segment>,
): { entries: RecordedEntry[]; uncorrected: Segment[] } {
  const { segments } = input;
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
  const correctedSegmentIds = new Set(
    applications.flatMap(({ sources }) =>
      sources.flatMap(({ kind, id }) => (kind === 'canonical_segment' ? [id] : [])),
    ),
  );
  const correctedSessionIds = new Set(
    segments.flatMap(({ segment }) => (correctedSegmentIds.has(segment.id) ? [segment.sessionId] : [])),
  );
  const { now } = input.window;
  const correctedDays = new Set([
    ...segments.flatMap((segment) =>
      correctedSessionIds.has(segment.segment.sessionId) ? daysOfPerson(segment, now) : [],
    ),
    ...applications.flatMap(({ snapshot }) =>
      snapshot.facts.map((fact) => dayOfPerson(fact.employeeRecordId, correctionDayOwner(fact))),
    ),
  ]);
  const readWholeIds = new Set(
    segments.flatMap((segment) =>
      daysOfPerson(segment, now).some((day) => correctedDays.has(day)) ? [segment.segment.sessionId] : [],
    ),
  );
  const { corrected = [], uncorrected = [] } = Object.groupBy(segments, ({ segment }) =>
    readWholeIds.has(segment.sessionId) ? 'corrected' : 'uncorrected',
  );
  return { entries: readSessionsWhole({ ...input, applications, segments: corrected }), uncorrected };
}
