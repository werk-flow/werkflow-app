import type { TimeEntry, TimeEntryType } from '@/lib/time-tracking/types';
import { formatBerlinLocalDate, getLocalDayStart, getLocalDayEnd } from '@werkflow/domain/berlin';
import type { RunningActivity } from '@/lib/time-tracking/segments';
import { resumesAtBreakEnd } from '@werkflow/domain/time-entries';
import { validateDayEntrySequence } from '@/lib/time-tracking/validation';
import { applyCorrectionFacts, openFactOf, replacedSegmentIds } from './projection';
import { atMidnight, canSplitAt, isOpenTooLong } from './shift-end';
import {
  correctionFactIdOf,
  type TimeCorrectionApplicationProjection,
  type TimeCorrectionFact,
} from './types';

/** The instant whose Berlin day owns a fact: a clock_out or break_end at 00:00 closes the preceding day. */
export function correctionDayOwner(entry: Pick<TimeEntry, 'timestamp' | 'entryType'>): Date {
  const timestamp = new Date(entry.timestamp);
  const closesAtMidnight =
    ['clock_out', 'break_end'].includes(entry.entryType) &&
    timestamp.getTime() === getLocalDayStart(timestamp).getTime();
  return closesAtMidnight ? new Date(timestamp.getTime() - 1) : timestamp;
}

function nextBerlinMidnight(instant: Date): number {
  return getLocalDayEnd(instant).getTime() + 1;
}

/** Whether `next` carries on the time that the opening `open` left running, rather than starting new time. */
function continuesOpenTime(open: TimeEntryType, next: TimeEntryType): boolean {
  return open === 'break_start'
    ? next === 'break_end' || next === 'clock_out'
    : next === 'clock_out' || next === 'break_start';
}

/**
 * Whether proposed time stays open across Berlin midnight for more than 24
 * hours. Checked before the midnight split, so a span of years never builds a
 * fact per midnight. A day piece of recorded time never crosses midnight, so
 * it stays correctable even on the 25-hour day of the autumn clock change.
 */
export function exceedsLongestOpenTime(facts: readonly TimeCorrectionFact[]): boolean {
  const opened = new Map<string, TimeCorrectionFact>();
  for (const fact of facts) {
    const start = opened.get(fact.userId);
    if (start && isOpenTooLong(start, fact)) return true;
    if (fact.entryType === 'clock_out') opened.delete(fact.userId);
    // A clock_in right after break_end resumes the same open time, so only a clock_in after
    // a clock_out starts a new one.
    else if (!start) opened.set(fact.userId, fact);
  }
  return false;
}

/** How the id of a fact that the midnight split adds ends. */
const midnightSuffix = (timestamp: string, entryType: TimeEntryType) =>
  `@${new Date(timestamp).toISOString()}:${entryType}`;

/**
 * Splits proposed time that runs past Berlin midnight into one piece per day,
 * as live capture projects an overnight session: the open time closes at
 * 00:00 and reopens at 00:00. Each day then validates, displays, counts and
 * meets the closed-period guard on its own facts. Call it only on facts that
 * `exceedsLongestOpenTime` accepts: it adds facts for every midnight.
 */
export function splitCorrectionFactsAtMidnight(facts: readonly TimeCorrectionFact[]): TimeCorrectionFact[] {
  const open = new Map<string, TimeCorrectionFact>();
  const split: TimeCorrectionFact[] = [];
  for (const fact of facts) {
    const opening = open.get(fact.userId);
    if (opening && continuesOpenTime(opening.entryType, fact.entryType)) {
      const types: TimeEntryType[] =
        opening.entryType === 'break_start'
          ? ['break_end', 'clock_out', 'clock_in', 'break_start']
          : ['clock_out', 'clock_in'];
      const until = correctionDayOwner(fact).getTime();
      for (
        let midnight = nextBerlinMidnight(correctionDayOwner(opening));
        midnight <= until;
        midnight = nextBerlinMidnight(new Date(midnight))
      ) {
        const timestamp = new Date(midnight).toISOString();
        split.push(
          ...types.map((entryType) => ({
            ...opening,
            factId: `${opening.factId}${midnightSuffix(timestamp, entryType)}`,
            entryType,
            timestamp,
          })),
        );
      }
    }
    split.push(fact);
    if (fact.entryType === 'clock_out') open.delete(fact.userId);
    else open.set(fact.userId, fact);
  }
  // Stable: another person's facts may fall between an opening and its close.
  return split.sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
}

/**
 * Whether a candidate leaves time open on one Berlin day and closes it on a
 * later one. Only a correction that carries both its start and its end is
 * split at midnight, so this one cannot be applied.
 */
function closesAcrossMidnight(entries: readonly TimeEntry[], candidateIds: ReadonlySet<string>): boolean {
  const open = new Map<string, TimeEntry>();
  for (const entry of entries) {
    if (entry.status === 'rejected' || entry.status === 'pending_delete') continue;
    const opening = open.get(entry.userId);
    if (
      opening &&
      continuesOpenTime(opening.entryType, entry.entryType) &&
      formatBerlinLocalDate(correctionDayOwner(opening)) !==
        formatBerlinLocalDate(correctionDayOwner(entry)) &&
      [opening, entry].some(
        (boundary) => boundary.correctionApplicationId && candidateIds.has(boundary.correctionApplicationId),
      )
    )
      return true;
    if (entry.entryType === 'clock_out') open.delete(entry.userId);
    else open.set(entry.userId, entry);
  }
  return false;
}

export function correctionTimelineWindow(
  facts: readonly TimeCorrectionFact[],
): { affectedDays: Set<string>; from: string; to: string; userIds: string[] } | null {
  if (!facts.length) return null;
  const owners = facts.map(correctionDayOwner);
  return {
    affectedDays: new Set(
      facts.map((fact) => `${fact.userId}:${formatBerlinLocalDate(correctionDayOwner(fact))}`),
    ),
    // The day before is read too, so time left open the evening before meets the midnight rule.
    from: getLocalDayStart(
      new Date(getLocalDayStart(new Date(Math.min(...owners.map((date) => date.getTime())))).getTime() - 1),
    ).toISOString(),
    // The closing boundary belongs to this day even when it lands at the next midnight.
    to: new Date(
      getLocalDayEnd(new Date(Math.max(...owners.map((date) => date.getTime())))).getTime() + 1,
    ).toISOString(),
    userIds: [...new Set(facts.map((fact) => fact.userId))],
  };
}

/** Each person's entries that count, by the Berlin day that owns them (`correctionDayOwner`). */
function entriesByDay(entries: readonly TimeEntry[]): Map<string, TimeEntry[]> {
  return Map.groupBy(
    entries.filter((entry) => entry.status !== 'rejected' && entry.status !== 'pending_delete'),
    (entry) => `${entry.userId}:${formatBerlinLocalDate(correctionDayOwner(entry))}`,
  );
}

type Shift = { entries: TimeEntry[]; ended: boolean };

/**
 * The shifts of one day, each from its clock-in to its clock-out. A clock-in right after a break
 * end that `mayResume` admits goes on with the shift, any other one starts the next. Entries before
 * the first clock-in belong to none.
 */
function shiftsOf(
  day: readonly TimeEntry[],
  mayResume: (clockIn: TimeEntry, breakEnd: TimeEntry) => boolean,
): Shift[] {
  const shifts: Shift[] = [];
  for (const [index, entry] of day.entries()) {
    const current = shifts.at(-1);
    const running = current?.ended === false ? current : undefined;
    const previous = day[index - 1];
    const resumes = running && previous && resumesAtBreakEnd(previous, entry) && mayResume(entry, previous);
    if (entry.entryType === 'clock_in' && !resumes) {
      shifts.push({ entries: [entry], ended: false });
    } else if (running) {
      running.entries.push(entry);
      running.ended = entry.entryType === 'clock_out';
    }
  }
  return shifts;
}

/**
 * What each entry of a correction stands for among those it replaces. Entries that only changed
 * their times keep the order of the proposal, so each stands for the one in its place; what the
 * midnight split added goes on with the entry before it. In any other correction an entry stands for
 * the one of its kind and instant, else for all of its day, else for all.
 */
function originsOfCorrected(
  replaced: readonly TimeEntry[],
  corrected: readonly TimeEntry[],
): Map<TimeEntry, TimeEntry[]> {
  const kindsOf = (entries: readonly TimeEntry[]) => entries.map(({ entryType }) => entryType).join();
  // A client may choose the ids of a split, so the mark counts at a Berlin midnight only.
  const proposed = corrected.filter(
    ({ id, timestamp, entryType }) =>
      !id.endsWith(midnightSuffix(timestamp, entryType)) ||
      Date.parse(timestamp) !== getLocalDayStart(new Date(timestamp)).getTime(),
  );
  const inPlace = [corrected, proposed].find((entries) => kindsOf(entries) === kindsOf(replaced));
  if (inPlace) {
    let place = 0;
    return new Map(
      corrected.map((entry) => {
        if (inPlace[place + 1] === entry) place += 1;
        return [entry, replaced.slice(place, place + 1)];
      }),
    );
  }
  const dayOf = (entry: TimeEntry) => formatBerlinLocalDate(correctionDayOwner(entry));
  return new Map(
    corrected.map((entry) => {
      const same = replaced.filter(
        ({ entryType, timestamp }) =>
          entryType === entry.entryType && Date.parse(timestamp) === Date.parse(entry.timestamp),
      );
      const ofThatDay = replaced.filter((origin) => dayOf(origin) === dayOf(entry));
      return [entry, [same, ofThatDay].find((origins) => origins.length) ?? [...replaced]];
    }),
  );
}

/** Whether a correction only adds time: it replaces nothing recorded, itself or through earlier ones. */
function onlyAddsTime(
  applicationId: string | undefined,
  applicationById: ReadonlyMap<string, TimeCorrectionApplicationProjection>,
): boolean {
  const application = applicationById.get(applicationId ?? '');
  return (
    application?.sources.every(
      ({ kind, id }) => kind === 'correction_application' && onlyAddsTime(id, applicationById),
    ) ?? false
  );
}

/**
 * Whether the candidates leave a shift without its end that had one. A shift is known by its
 * clock-in: one left open needs a shift that was open that day for itself alone, unless it is added
 * time, which replaces nothing. Other entries of an ended shift may move into open time while an
 * end of their own shift stays. A clock-in goes on after a break only when it, or one it replaces,
 * did so before, so another shift's start never stands in for a lost end. Added work is a shift of
 * its own also at another shift's break end: deleted, it leaves the shift before it open, as it was.
 */
function reopensEndedShift(input: {
  before: readonly TimeEntry[];
  applications: readonly TimeCorrectionApplicationProjection[];
  daysAfter: readonly (readonly TimeEntry[])[];
  candidates: readonly TimeCorrectionApplicationProjection[];
  organizationId: string;
}): boolean {
  const { before, candidates, organizationId } = input;
  const applicationById = new Map(input.applications.map((entry) => [entry.applicationId, entry]));
  const recorded = [...entriesByDay(before).values()].flatMap((day) =>
    shiftsOf(
      day,
      (clockIn, breakEnd) =>
        clockIn.correctionApplicationId === breakEnd.correctionApplicationId ||
        !onlyAddsTime(clockIn.correctionApplicationId, applicationById),
    ),
  );
  const shiftOf = new Map(recorded.flatMap((shift) => shift.entries.map((entry) => [entry, shift] as const)));
  const origins = new Map(
    candidates.flatMap((candidate) => {
      const removal = { ...candidate, snapshot: { ...candidate.snapshot, facts: [] } };
      const kept = new Set(applyCorrectionFacts(before, [removal], organizationId));
      const replaced = before.filter((entry) => !kept.has(entry));
      // In the order of the facts, which `compareTimeEntries` changes for equal times.
      const place = new Map(candidate.snapshot.facts.map(({ factId }, index) => [factId, index]));
      // What live capture recorded after the correction has no fact and follows them all.
      const placeOf = (entry: TimeEntry) => place.get(correctionFactIdOf(entry) ?? '') ?? place.size;
      const corrected = input.daysAfter
        .flat()
        .filter((entry) => entry.correctionApplicationId === candidate.applicationId)
        .sort((left, right) => placeOf(left) - placeOf(right));
      return [...originsOfCorrected(replaced, corrected)];
    }),
  );
  const originsOf = (entry: TimeEntry) => origins.get(entry) ?? [entry];
  const shiftsBefore = (entry: TimeEntry) => originsOf(entry).flatMap((origin) => shiftOf.get(origin) ?? []);
  const mayResume = (clockIn: TimeEntry) =>
    originsOf(clockIn).some(
      (origin) => origin.entryType === 'clock_in' && shiftOf.get(origin)?.entries[0] !== origin,
    );
  const after = input.daysAfter.flatMap((day) => shiftsOf(day, mayResume));
  const keepsEnd = new Set(
    after.flatMap((shift) => (shift.ended ? shift.entries.flatMap(shiftsBefore) : [])),
  );
  const stillOpen = new Set<Shift>();
  return after
    .filter((shift) => !shift.ended)
    .some(({ entries: [clockIn, ...rest] }) => {
      const stoodFor = clockIn ? shiftsBefore(clockIn) : [];
      const open = stoodFor.find((shift) => !shift.ended && !stillOpen.has(shift));
      if (open) stillOpen.add(open);
      return (
        (stoodFor.length > 0 && !open) ||
        rest.some((entry) => {
          const shifts = shiftsBefore(entry);
          return shifts.length > 0 && shifts.every((shift) => shift.ended && !keepsEnd.has(shift));
        })
      );
    });
}

type CorrectionTimelineRefusal =
  | 'correction_timeline_conflict'
  | 'correction_crosses_midnight'
  | 'correction_ends_running_time';

/**
 * Whether a candidate corrects an activity that still runs and does not leave it running: a deletion,
 * an end, another person, or a break in place of work. The clock runs on in all of these, and what it
 * records after them would count nowhere or as something else.
 */
function stopsRunningActivity(
  running: ReadonlyMap<string, RunningActivity>,
  applications: readonly TimeCorrectionApplicationProjection[],
  candidates: readonly TimeCorrectionApplicationProjection[],
): boolean {
  const applicationById = new Map(applications.map((entry) => [entry.applicationId, entry]));
  return candidates.some((candidate) => {
    const open = openFactOf(candidate.snapshot.facts);
    return replacedSegmentIds(candidate, applicationById).some((segmentId) => {
      const activity = running.get(segmentId);
      return (
        activity !== undefined &&
        (open?.userId !== activity.userId ||
          (open.entryType === 'break_start') !== (activity.kind === 'break'))
      );
    });
  });
}

/** The clock-outs inside a day where the next boundary clocks in again at once. */
const switchesIn = <Entry extends Pick<TimeEntry, 'entryType' | 'timestamp'>>(entries: readonly Entry[]) =>
  entries.filter((close, index) => {
    const next = entries[index + 1];
    const isSwitch = close.entryType === 'clock_out' && next?.entryType === 'clock_in' && !atMidnight(close);
    return isSwitch && Date.parse(next.timestamp) === Date.parse(close.timestamp);
  });

/**
 * Whether a split loses its activity or a piece that a job counts: it stands between its own opening and the
 * next boundary, with room on both sides (`canSplitAt`). A switch inside a correction is a split when a
 * candidate adds it, or when a break ends the corrected time. An added break takes no piece from its job.
 */
function breaksSplit(input: {
  entries: readonly TimeEntry[];
  applications: readonly TimeCorrectionApplicationProjection[];
  candidates: readonly TimeCorrectionApplicationProjection[];
}): boolean {
  const applicationById = new Map(
    [...input.applications, ...input.candidates].map((entry) => [entry.applicationId, entry]),
  );
  const candidateOf = (entry: TimeEntry | undefined) =>
    input.candidates.find(({ applicationId }) => applicationId === entry?.correctionApplicationId);
  const counted = input.entries.filter(({ status }) => status !== 'rejected' && status !== 'pending_delete');
  return [...Map.groupBy(counted, ({ userId }) => userId).values()].some((timeline) =>
    switchesIn(timeline).some((close) => {
      const isOwn = (entry: TimeEntry | undefined) =>
        entry?.correctionApplicationId === close.correctionApplicationId;
      const isAdded = (entry: TimeEntry) =>
        !isOwn(entry) && onlyAddsTime(entry.correctionApplicationId, applicationById);
      const at = new Date(close.timestamp);
      const around = timeline.filter((entry) => !isAdded(entry) || Date.parse(entry.timestamp) !== +at);
      const place = around.indexOf(close);
      const [previous, reopening, next] = [place - 1, place + 1, place + 2].map((index) => around[index]);
      const { before, snapshot } = candidateOf(close) ?? {};
      const isSplit =
        timeline.findLast(isOwn)?.entryType !== 'clock_out' ||
        (before?.facts.length && switchesIn(snapshot?.facts ?? []).length > switchesIn(before.facts).length);
      if (!close.correctionApplicationId || !isOwn(reopening) || !isSplit || !previous || !next) return false;
      const opening = around.slice(0, place).findLast((entry) => !isAdded(entry));
      return (
        [opening, previous, close, next].some(candidateOf) &&
        !(isOwn(opening) && canSplitAt(new Date(previous.timestamp), at, new Date(next.timestamp)))
      );
    }),
  );
}

/**
 * Whether a kept entry is the recorded start of running time that a candidate corrected. At a Berlin
 * midnight it looks like time that goes on (`recordedAfterOpenFact`), but the candidate replaced it.
 */
function isReplacedStart(
  entry: TimeEntry,
  running: ReadonlyMap<string, RunningActivity> | undefined,
): boolean {
  const activity = entry.correctionApplicationId ? running?.get(entry.canonicalSegmentId ?? '') : undefined;
  return activity !== undefined && Date.parse(entry.timestamp) === Date.parse(activity.startedAt);
}

/**
 * Validate the composed result, including both employees of a reassignment. Null when every affected
 * day keeps a valid sequence, no shift loses its end, a split stays in its activity and running time
 * runs on, else the rule it breaks.
 */
export function validateCorrectionTimeline(input: {
  entries: readonly TimeEntry[];
  applications: readonly TimeCorrectionApplicationProjection[];
  candidates: readonly TimeCorrectionApplicationProjection[];
  organizationId: string;
  affectedDays: ReadonlySet<string>;
  /** The live segments without an end; `entries` holds them as if they ended now. */
  running?: ReadonlyMap<string, RunningActivity>;
  /** The candidates that corrected open time: they did not know an end recorded since. */
  correctedOpenTime?: ReadonlySet<string>;
}): CorrectionTimelineRefusal | null {
  const { applications, candidates, organizationId, running, correctedOpenTime } = input;
  if (running?.size && stopsRunningActivity(running, applications, candidates))
    return 'correction_ends_running_time';
  const before = applyCorrectionFacts(input.entries, applications, organizationId);
  // The candidates replace entries of `before` itself, so an entry they leave alone stays the same object.
  const candidateIds = new Set(candidates.map((candidate) => candidate.applicationId));
  const entries = applyCorrectionFacts(
    before,
    candidates,
    organizationId,
    new Set([...candidateIds].filter((id) => !correctedOpenTime?.has(id))),
  ).filter((entry) => !isReplacedStart(entry, running));
  const daysBefore = entriesByDay(before);
  const affected = [...entriesByDay(entries)].filter(([key]) => input.affectedDays.has(key));
  const daysAfter = affected.map(([, day]) => day);
  if (affected.every(([key, day]) => validateDayEntrySequence(day, daysBefore.get(key)).valid)) {
    return reopensEndedShift({ before, applications, daysAfter, candidates, organizationId }) ||
      breaksSplit({ entries, applications, candidates })
      ? 'correction_timeline_conflict'
      : null;
  }
  return closesAcrossMidnight(entries, candidateIds)
    ? 'correction_crosses_midnight'
    : 'correction_timeline_conflict';
}
