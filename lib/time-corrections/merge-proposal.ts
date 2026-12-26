import type { ActionResult } from '@/lib/action-result';
import { getLocalDayStart } from '@werkflow/domain/berlin';
import { isSameActivitySelection } from '@/lib/time-tracking/clock-actions';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import {
  atMidnight,
  canEndAtLastBreak,
  canSplitAt,
  isFromClock,
  isOpenTooLong,
  isSession,
  partsOfShiftEnd,
  withBreakBoundaries,
} from './shift-end';
import { countedKindOf } from './snapshot-segments';
import { correctionDayOwner } from './timeline-validation';
import type { TimeCorrectionFact, TimeCorrectionSnapshot } from './types';
import type { SubmitTimeCorrectionInput } from './validation';

/** Whether a proposed activity needs context that its facts do not carry. */
export function isActivityContextMissing(
  fact: Pick<SubmitTimeCorrectionInput['proposedFacts'][number], 'activity' | 'activityKind'>,
): boolean {
  return (
    !fact.activity &&
    (fact.activityKind === 'travel' ||
      fact.activityKind === 'standby' ||
      fact.activityKind === 'internal_activity')
  );
}

/** The minute of an instant: the dialog sends a typed time to the minute. */
const minuteOf = (timestamp: string) => Math.floor(Date.parse(timestamp) / 60_000);

/**
 * The split time of a proposal, for every kind of source: the two pieces meet there, inside the
 * activity, and the activity keeps its recorded start and end, which the proposal names to the
 * minute. A split that ended the activity earlier, or left a gap, would drop recorded time, and so
 * would a piece too short to count (`canSplitAt`). Time that counts as a break is no job's to share.
 */
function splitTimeOf(
  opening: TimeCorrectionFact,
  closing: TimeCorrectionFact,
  proposed: TimeCorrectionSnapshot,
): ActionResult<{ at: string }> {
  const [first, firstEnd, second, secondEnd] = proposed.facts;
  const at = firstEnd?.timestamp;
  if (
    !first ||
    !at ||
    !secondEnd ||
    proposed.facts.map((fact) => fact.entryType).join() !== 'clock_in,clock_out,clock_in,clock_out' ||
    second?.timestamp !== at
  ) {
    return { success: false, error: 'invalid_shape' };
  }
  if (countedKindOf(opening) === 'break') return REACHES_PAST_INTERVAL;
  const keepsBounds =
    minuteOf(first.timestamp) === minuteOf(opening.timestamp) &&
    minuteOf(secondEnd.timestamp) === minuteOf(closing.timestamp) &&
    canSplitAt(new Date(opening.timestamp), new Date(at), new Date(closing.timestamp));
  if (!keepsBounds) return { success: false, error: 'time_correction_split_keeps_session_bounds' };
  return isOpenTooLong(opening, firstEnd) || isOpenTooLong(second, closing)
    ? { success: false, error: 'correction_open_time_too_long' }
    : { success: true, at };
}

/**
 * The facts of one activity, `opening` its first, split at a time inside it: every stored fact stays,
 * and a clock-out and clock-in of the same activity, job and person join the two pieces. A time where
 * they already meet, as at midnight, adds nothing.
 */
function splitAt(
  facts: readonly TimeCorrectionFact[],
  opening: TimeCorrectionFact,
  timestamp: string,
  newFactIdPrefix: string,
): TimeCorrectionFact[] {
  const at = Date.parse(timestamp);
  if (facts.some((fact) => Date.parse(fact.timestamp) === at)) return [...facts];
  const before = facts.filter((fact) => Date.parse(fact.timestamp) < at);
  return [
    ...before,
    { ...opening, factId: `${newFactIdPrefix}:0`, entryType: 'clock_out', timestamp },
    { ...opening, factId: `${newFactIdPrefix}:1`, entryType: 'clock_in', timestamp },
    ...facts.slice(before.length),
  ];
}

/**
 * A split of a whole source: live-captured time, over midnight too, whose start and end are those
 * of the whole time. It adds the split time only. A start or end that a break beside it holds stays
 * the break's; `end` is where that break starts (`breakThatEnds`). A source without an end, such as
 * time that still runs or one older entry, has none to keep and is refused, and so is a break.
 */
export function splitSource(
  before: TimeCorrectionSnapshot,
  proposed: TimeCorrectionSnapshot,
  end: string | null,
  newFactIdPrefix: string,
): ActionResult<{ snapshot: TimeCorrectionSnapshot }> {
  const stored = before.facts[0];
  // The split form sends only kind and job. Legacy work may have no explicit activity kind.
  const facts = proposed.facts.map((piece) =>
    stored?.activity ? { ...piece, activity: stored.activity } : piece,
  );
  if (
    facts.some(
      (piece) =>
        isActivityContextMissing(piece) ||
        (stored && (piece.activityKind !== (stored.activityKind ?? 'work') || piece.jobId !== stored.jobId)),
    )
  )
    return { success: false, error: 'activity_context_required' };
  const whole = withBreakBoundaries(before.facts, end);
  const closing = whole.at(-1);
  // Pairs of clock-in and clock-out only, one per day: anything else is no single activity.
  const inPairs = whole.every(
    (fact, index) => fact.entryType === (index % 2 === 0 ? 'clock_in' : 'clock_out'),
  );
  if (!stored || closing?.entryType !== 'clock_out' || !inPairs)
    return { success: false, error: 'calendar_incomplete_source' };
  const split = splitTimeOf(stored, closing, { schemaVersion: 1, facts });
  if (!split.success) return split;
  return {
    success: true,
    snapshot: { schemaVersion: 1, facts: splitAt(before.facts, stored, split.at, newFactIdPrefix) },
  };
}

/**
 * The activity that a correction makes of a break from before live capture. A real break there may
 * carry the kind „work“, so only a stored activity tells that it is a break no more. It may also name a
 * job, which the time does not count on, as a live break names none.
 */
function activityOfOlderBreak(
  { entryType }: TimeCorrectionFact,
  kind: TimeCorrectionFact['activityKind'],
): Partial<TimeCorrectionFact> {
  if (entryType !== 'break_start' || (kind !== 'work' && kind !== 'callout')) return {};
  return { jobId: null, activity: { kind, allocationKind: 'unallocated', jobId: null } };
}

export function mergeCorrectionProposal(
  kind: Exclude<SubmitTimeCorrectionInput['kind'], 'split'>,
  before: TimeCorrectionSnapshot,
  proposed: TimeCorrectionSnapshot,
): TimeCorrectionSnapshot | null {
  const patch = proposed.facts[0];
  if (!patch || before.facts.length === 0) return proposed;
  if (kind === 'reclassify' || kind === 'reallocate') {
    const facts: TimeCorrectionFact[] = [];
    for (const fact of before.facts) {
      if (!fact.activity) {
        facts.push(
          kind === 'reclassify'
            ? {
                ...fact,
                activityKind: patch.activityKind,
                ...activityOfOlderBreak(fact, patch.activityKind),
              }
            : { ...fact, jobId: patch.jobId },
        );
        continue;
      }
      const activityKind = kind === 'reclassify' ? patch.activityKind : fact.activity.kind;
      // A transition-only form cannot supply new travel, standby or internal context.
      if (
        !activityKind ||
        (activityKind !== fact.activity.kind && !['work', 'callout', 'break'].includes(activityKind))
      )
        return null;
      if (kind === 'reclassify' && before.facts.some((other) => other.activity?.kind !== fact.activity?.kind))
        return null;
      const jobId = kind === 'reallocate' ? patch.jobId : fact.jobId;
      const allocation = jobId
        ? { allocationKind: 'job' as const, jobId }
        : { allocationKind: 'unallocated' as const, jobId: null };
      const activity: TimeActivitySelection =
        activityKind === 'work' || activityKind === 'callout'
          ? { kind: activityKind, ...allocation }
          : activityKind === 'break'
            ? { kind: 'break', allocationKind: 'none' }
            : fact.activity.kind === 'travel'
              ? { ...fact.activity, ...allocation }
              : fact.activity;
      if (kind === 'reallocate' && !['work', 'callout', 'travel'].includes(activity.kind)) {
        facts.push(fact);
        continue;
      }
      facts.push({
        ...fact,
        activity,
        activityKind: activity.kind,
        jobId: 'jobId' in activity ? (activity.jobId ?? null) : null,
      });
    }
    return { schemaVersion: 1, facts };
  }
  if (kind === 'reassign') {
    return {
      schemaVersion: 1,
      facts: before.facts.map((fact) => ({
        ...fact,
        employeeRecordId: patch.employeeRecordId,
        userId: patch.userId,
      })),
    };
  }
  if (kind !== 'edit') return proposed;
  return editSource(before, proposed, patch);
}

/** Facts of one activity context: the same activity, job and person throughout. */
function sharesOneContext(facts: readonly TimeCorrectionFact[]): boolean {
  const [first] = facts;
  return facts.every(
    (fact) =>
      fact.activityKind === first?.activityKind &&
      fact.jobId === first?.jobId &&
      fact.userId === first?.userId &&
      fact.employeeRecordId === first?.employeeRecordId &&
      // The qualifiers too: a travel role or route of a later piece must not be lost.
      ((!fact.activity && !first?.activity) || isSameActivitySelection(fact.activity, first?.activity)),
  );
}

/** Whether both facts exist and lie at one instant. */
const atOneInstant = (left: TimeCorrectionFact | undefined, right: TimeCorrectionFact | undefined) =>
  left !== undefined && right !== undefined && Date.parse(left.timestamp) === Date.parse(right.timestamp);

/**
 * Whether the clock-out at `index` ends time in a break: the break ends at the same instant. Work
 * that goes on at that instant, as after a break up to midnight, starts at the break end instead.
 */
function endsInBreak(facts: readonly TimeCorrectionFact[], index: number): boolean {
  const [pause, close, next] = [facts[index - 1], facts[index], facts[index + 1]];
  if (
    pause?.entryType !== 'break_end' ||
    close?.entryType !== 'clock_out' ||
    pause.userId !== close.userId ||
    !atOneInstant(pause, close)
  )
    return false;
  return pause.activityKind === 'break' || next?.entryType !== 'clock_in' || !atOneInstant(close, next);
}

/**
 * Time that ended in a break keeps ending in it: its break end and its clock-out are one end, so
 * a new time of one is the other's too. A time between them would read as work in the weekly view
 * and as break in the Zeitkonto. `moved` holds the facts of `before` in the same order; when both
 * moved, the clock-out decides.
 */
export function moveBreakWithEnd(
  before: readonly TimeCorrectionFact[],
  moved: readonly TimeCorrectionFact[],
): TimeCorrectionFact[] {
  const facts = [...moved];
  for (const index of before.keys()) {
    const [pause, close, recorded] = [facts[index - 1], facts[index], before[index]];
    if (!pause || !close || !recorded || !endsInBreak(before, index)) continue;
    const closeMoved = Date.parse(close.timestamp) !== Date.parse(recorded.timestamp);
    const { timestamp } = closeMoved ? close : pause;
    facts.splice(index - 1, 2, { ...pause, timestamp }, { ...close, timestamp });
  }
  return facts;
}

/** The start of the Berlin day that owns a fact. */
const dayOf = (fact: TimeCorrectionFact) => getLocalDayStart(correctionDayOwner(fact)).getTime();

/** Whether the break end at `index` only joins the day pieces of a break that runs on over midnight. */
function joinsBreakAtMidnight(facts: readonly TimeCorrectionFact[], index: number): boolean {
  const pause = facts[index];
  const join = facts.slice(index + 1, index + 4);
  const resumed = join.at(-1);
  return (
    pause !== undefined &&
    resumed !== undefined &&
    join.map((fact) => fact.entryType).join() === 'clock_out,clock_in,break_start' &&
    join.every((fact) => atOneInstant(fact, pause)) &&
    dayOf(resumed) !== dayOf(pause)
  );
}

/** Whether the break start at `index` and the clock-in before it are one start of a break, or of what it became. */
function startsInBreak(facts: readonly TimeCorrectionFact[], index: number): boolean {
  const [lead, start] = [facts[index - 1], facts[index]];
  return (
    start?.entryType === 'break_start' &&
    lead?.entryType === 'clock_in' &&
    (lead.activityKind === 'break' || countedKindOf(start) !== 'break') &&
    lead.userId === start.userId &&
    atOneInstant(lead, start)
  );
}

/**
 * Time that starts in a break keeps starting in it: a new break start is the clock-in's too, as at
 * the end in `moveBreakWithEnd`. A clock-in left behind would still read as break from there on.
 */
function moveStartWithBreak(
  before: readonly TimeCorrectionFact[],
  moved: readonly TimeCorrectionFact[],
): TimeCorrectionFact[] {
  return moved.map((fact, index) => {
    const start = moved[index + 1];
    return start?.entryType === 'break_start' &&
      startsInBreak(before, index + 1) &&
      atOneInstant(fact, before[index])
      ? { ...fact, timestamp: start.timestamp }
      : fact;
  });
}

/** Whether the time after a fact is break. Stored facts may name no activity, but a break start is one. */
const opensBreak = (fact: TimeCorrectionFact | undefined) =>
  fact?.entryType === 'break_start' || (fact?.entryType !== 'clock_out' && fact?.activityKind === 'break');

/**
 * Whether an edit moves the start of a break at 00:00 that began on the day before. There the
 * clock-in and the break start, when there is one, only continue it, so they are no start to move.
 * What ran up to 00:00 tells it from a break that really starts there: the last fact before it
 * opened that time, while a clock-out at 00:00 may name either activity.
 */
export function movesStartOfRunningBreak(
  before: readonly TimeCorrectionFact[],
  moved: readonly TimeCorrectionFact[],
): boolean {
  return before.some((fact, index) => {
    const start = moved[index];
    const next = before[index + 1];
    return (
      (fact.entryType === 'clock_in' || fact.entryType === 'break_start') &&
      start?.entryType === fact.entryType &&
      !atOneInstant(fact, start) &&
      atMidnight(fact) &&
      (opensBreak(fact) || (atOneInstant(fact, next) && opensBreak(next))) &&
      opensBreak(
        before.findLast(
          (other) => other.userId === fact.userId && Date.parse(other.timestamp) < Date.parse(fact.timestamp),
        ),
      )
    );
  });
}

/**
 * Whether a new break end is a new end of time that ended in a break: that break is the only one,
 * so the edit can mean no other, and something of it is left. The edit names no fact, only the
 * type of its entry, so with several breaks it is never read as the end of the whole time.
 */
function endsOnlyBreak(facts: readonly TimeCorrectionFact[], newEnd: number): boolean {
  const start = facts.find((fact) => fact.entryType === 'break_start');
  const breakEnds = facts.filter(
    (fact, index) => fact.entryType === 'break_end' && !joinsBreakAtMidnight(facts, index),
  );
  return (
    endsInBreak(facts, facts.length - 1) &&
    breakEnds.length === 1 &&
    start !== undefined &&
    Date.parse(start.timestamp) < newEnd
  );
}

/**
 * Whether a new end moves the switch that ends the first piece of work, not the end of the whole
 * time: that piece meets the next one at one instant within a day, at or after the new end.
 */
function movesFirstSwitch(facts: readonly TimeCorrectionFact[], newEnd: number): boolean {
  const index = facts.findIndex((fact) => fact.entryType === 'clock_out');
  const [close, open] = [facts[index], facts[index + 1]];
  return (
    close !== undefined &&
    open !== undefined &&
    newEnd <= Date.parse(close.timestamp) &&
    Date.parse(open.timestamp) === Date.parse(close.timestamp) &&
    dayOf(open) === dayOf(close)
  );
}

/** Whether the clock-out at `index` only closes the day of time that runs on over midnight. */
function closesDayOnly(facts: readonly TimeCorrectionFact[], index: number): boolean {
  const [close, open] = [facts[index], facts[index + 1]];
  return (
    close !== undefined &&
    open?.entryType === 'clock_in' &&
    atOneInstant(close, open) &&
    dayOf(open) !== dayOf(close)
  );
}

/**
 * Whether the fact at `index` is an end of the whole time: its last end, or the end that it has at
 * 00:00 because it runs on over midnight. A new time of either ends the time there.
 */
function endsWholeTime(facts: readonly TimeCorrectionFact[], index: number): boolean {
  const fact = facts[index];
  if (fact?.entryType === 'clock_out') return index === facts.length - 1 || closesDayOnly(facts, index);
  return (
    fact?.entryType === 'break_end' &&
    (joinsBreakAtMidnight(facts, index) ||
      (index === facts.length - 2 && endsInBreak(facts, facts.length - 1)))
  );
}

/**
 * Time that runs into another Berlin day with its end moved: the facts before the new end stay,
 * breaks and gaps among them, the activity that runs then closes there, and all after it goes.
 * A break that the time ended in ends there too, as in `moveBreakWithEnd`. Submission splits the
 * result at midnight again. Null when the edit moves another boundary: the one at `opened`, or
 * without it the one that the type and the new time point to.
 */
function endOvernightTime(
  facts: readonly TimeCorrectionFact[],
  patch: TimeCorrectionFact,
  opened?: number,
): TimeCorrectionFact[] | null {
  const [opening] = facts;
  const closing = facts.at(-1);
  const pausedAtEnd = endsInBreak(facts, facts.length - 1);
  const newEnd = Date.parse(patch.timestamp);
  const movesEnd =
    opened !== undefined
      ? endsWholeTime(facts, opened)
      : patch.entryType === 'clock_out'
        ? !movesFirstSwitch(facts, newEnd)
        : patch.entryType === 'break_end' && endsOnlyBreak(facts, newEnd);
  if (!movesEnd || closing?.entryType !== 'clock_out' || !opening || dayOf(opening) === dayOf(closing))
    return null;
  // The source's own close goes too, also when the new end is later.
  const ends = facts.slice(pausedAtEnd ? -2 : -1);
  const kept = facts.slice(0, -ends.length).filter((fact) => Date.parse(fact.timestamp) < newEnd);
  const running = kept.at(-1);
  // A break end closes a break, so a time at which another activity ran is no new time of it.
  if (!running || (patch.entryType === 'break_end' && running.entryType !== 'break_start')) return null;
  // An end before that break leaves no break to end.
  const closes = running.entryType === 'break_start' ? ends : [closing];
  return [
    ...kept,
    ...closes.map(({ factId, entryType }) => ({ ...running, factId, entryType, timestamp: patch.timestamp })),
  ];
}

/** The facts with one boundary moved, and with it the break boundary that is the same start or end. */
const moveBoundary = (facts: readonly TimeCorrectionFact[], index: number, timestamp: string) =>
  moveBreakWithEnd(
    facts,
    moveStartWithBreak(
      facts,
      facts.map((fact, at) => (at === index ? { ...fact, timestamp } : fact)),
    ),
  );

const STALE_SOURCE = { success: false, error: 'time_correction_stale_source' } as const;

/**
 * An edit of one boundary of live time. `originalTimestamp` names the opened entry by its recorded
 * time, since a live fact has no id of its own. A request without it names only the type and the new
 * time and keeps the reading of `mergeCorrectionProposal`. When an entry of that type already has that
 * time, the request may mean to leave it as it is, so a reading that changes another one is refused.
 */
export function mergeLiveEdit(
  before: TimeCorrectionSnapshot,
  proposed: TimeCorrectionSnapshot,
  originalTimestamp: string | undefined,
): ActionResult<{ snapshot: TimeCorrectionSnapshot }> {
  const [patch, ...more] = proposed.facts;
  if (!patch || !before.facts.length) return { success: true, snapshot: proposed };
  const recordedAt = (timestamp: string) =>
    before.facts.findIndex(
      (fact) => fact.entryType === patch.entryType && Date.parse(fact.timestamp) === Date.parse(timestamp),
    );
  const isUnchanged = (facts: readonly TimeCorrectionFact[]) =>
    facts.length === before.facts.length &&
    facts.every((fact, index) => atOneInstant(fact, before.facts[index]));
  if (originalTimestamp === undefined) {
    const snapshot = editSource(before, proposed, patch);
    const isUnclear = !more.length && recordedAt(patch.timestamp) >= 0;
    return isUnclear && !isUnchanged(snapshot.facts) ? STALE_SOURCE : { success: true, snapshot };
  }
  // A named entry has one new time; more facts would change others too.
  const opened = more.length ? -1 : recordedAt(originalTimestamp);
  if (opened < 0) return STALE_SOURCE;
  if (recordedAt(patch.timestamp) === opened) return { success: true, snapshot: before };
  const facts =
    endOvernightTime(before.facts, patch, opened) ?? moveBoundary(before.facts, opened, patch.timestamp);
  return { success: true, snapshot: { schemaVersion: 1, facts } };
}

// An edit changes times only; the source's activity and job stay.
function editSource(
  before: TimeCorrectionSnapshot,
  proposed: TimeCorrectionSnapshot,
  patch: TimeCorrectionFact,
): TimeCorrectionSnapshot {
  const [opening] = before.facts;
  const [start, end] = proposed.facts;
  // One whole pair for a source of whole pairs (a span that may run over
  // several days) replaces it, so no later day piece survives the edit.
  if (
    opening &&
    proposed.facts.length === 2 &&
    start?.entryType === 'clock_in' &&
    end?.entryType === 'clock_out' &&
    before.facts.every((fact, index) => fact.entryType === (index % 2 === 0 ? 'clock_in' : 'clock_out')) &&
    before.facts.length % 2 === 0 &&
    sharesOneContext(before.facts)
  ) {
    return {
      schemaVersion: 1,
      facts: [start, end].map((fact) => ({
        ...opening,
        factId: fact.factId,
        entryType: fact.entryType,
        timestamp: fact.timestamp,
      })),
    };
  }
  const ended = proposed.facts.length === 1 ? endOvernightTime(before.facts, patch) : null;
  if (ended) return { schemaVersion: 1, facts: ended };
  const exactIndex = before.facts.findIndex((fact) => fact.entryType === patch.entryType);
  const directionIndex = before.facts.findIndex(
    (fact) =>
      ['clock_in', 'break_start'].includes(fact.entryType) ===
      ['clock_in', 'break_start'].includes(patch.entryType),
  );
  const targetIndex = exactIndex >= 0 ? exactIndex : directionIndex;
  if (targetIndex < 0) return proposed;
  return { schemaVersion: 1, facts: moveBoundary(before.facts, targetIndex, patch.timestamp) };
}

/**
 * A correction of one interval of an approved correction: the run up to a
 * clock-out that holds the named fact changes, every other fact stays as it
 * was. An edit moves exactly the named fact, and two facts that are one start
 * or one end of a break together (`moveStartWithBreak`, `moveBreakWithEnd`). A
 * reassignment moves an application of one interval whole, so every application
 * stays one person's. A deletion, split, reclassification or reallocation
 * changes an interval of one clock-in and its clock-out, or one activity of a
 * session with breaks (`changeSessionActivity`); anything else would reach past
 * the interval and is refused. A split keeps the stored activity and job with its details. Time
 * beside a break is such an interval too: the break holds its start or its end, and `end` is where the
 * break after the last interval starts (`breakThatEnds`). New facts get ids from `newFactIdPrefix`, so
 * none collides with a sibling's.
 */
export function mergeApplicationCorrection(input: {
  kind: SubmitTimeCorrectionInput['kind'];
  before: TimeCorrectionSnapshot;
  proposed: TimeCorrectionSnapshot;
  factId: string | undefined;
  newFactIdPrefix: string;
  end?: string | null;
}): ActionResult<{ snapshot: TimeCorrectionSnapshot }> {
  const { kind, before, proposed } = input;
  const matches = before.facts.flatMap((fact, index) => (fact.factId === input.factId ? [index] : []));
  const target = matches.length === 1 ? matches[0] : undefined;
  const named = target === undefined ? undefined : before.facts[target];
  if (target === undefined || !named) return { success: false, error: 'source_not_found' };
  const closes = before.facts.flatMap((fact, index) => (fact.entryType === 'clock_out' ? [index + 1] : []));
  const from = closes.filter((end) => end <= target).at(-1) ?? 0;
  const to = closes.find((end) => end > target) ?? before.facts.length;
  const replace = (facts: TimeCorrectionFact[]): ActionResult<{ snapshot: TimeCorrectionSnapshot }> => ({
    success: true,
    snapshot: {
      schemaVersion: 1,
      facts: [...before.facts.slice(0, from), ...facts, ...before.facts.slice(to)],
    },
  });
  if (kind === 'edit') {
    const [patch, ...rest] = proposed.facts;
    if (!patch || rest.length) return { success: false, error: 'invalid_shape' };
    const patched = before.facts.with(target, { ...named, timestamp: patch.timestamp });
    if (movesStartOfRunningBreak(before.facts, patched)) return CROSSES_MIDNIGHT;
    // Read with the facts after the interval, which tell whether its time goes on at its end.
    const edited = moveBreakWithEnd(before.facts, moveStartWithBreak(before.facts, patched)).slice(from, to);
    // One moved boundary stays on its day, and never carries its interval over midnight.
    const days = new Set([dayOf(named), ...edited.map(dayOf)]);
    return days.size > 1 ? CROSSES_MIDNIGHT : replace(edited);
  }
  const interval = before.facts.slice(from, to);
  if (kind === 'reassign') {
    // Moving part of an application would leave it with facts of two people, and moving a lone
    // boundary would leave the time it opens or closes open.
    if (interval.length !== before.facts.length || !isSession(interval)) return REACHES_PAST_INTERVAL;
    const moved = proposed.facts[0] ? mergeCorrectionProposal(kind, before, proposed) : null;
    return moved ? replace(moved.facts) : { success: false, error: 'invalid_shape' };
  }
  const [start, end, ...more] = interval;
  if (start?.entryType !== 'clock_in' || end?.entryType !== 'clock_out' || more.length) {
    const changed = changeSessionActivity({
      kind,
      session: interval,
      named: target - from,
      proposed,
      newFactIdPrefix: input.newFactIdPrefix,
      end: input.end ?? null,
    });
    return changed.success ? replace(changed.facts) : changed;
  }
  if (kind === 'split') {
    // The stored activity and job stay with their details; the proposal's are not read.
    const split = splitTimeOf(start, end, proposed);
    return split.success ? replace(splitAt(interval, start, split.at, input.newFactIdPrefix)) : split;
  }
  const merged = mergeCorrectionProposal(kind, { schemaVersion: 1, facts: interval }, proposed);
  if (!merged) return { success: false, error: 'activity_context_required' };
  return replace(merged.facts);
}

/** The refusal of a boundary that only a correction of the whole time over midnight can move. */
export const CROSSES_MIDNIGHT = { success: false, error: 'correction_crosses_midnight' } as const;

const REACHES_PAST_INTERVAL = { success: false, error: 'time_correction_multiple_intervals' } as const;

/** One activity of a session with breaks: the session's facts and where the activity starts. */
type SessionActivity = {
  session: TimeCorrectionFact[];
  startIndex: number;
  opening: TimeCorrectionFact;
  closing: TimeCorrectionFact;
  newFactIdPrefix: string;
};

type SessionChange = ActionResult<{ facts: TimeCorrectionFact[] }>;

/** A new fact of a session change: another fact's activity, job and person at a new boundary. */
const newSessionFact = (
  activity: SessionActivity,
  index: number,
  from: TimeCorrectionFact,
  change: Pick<TimeCorrectionFact, 'entryType' | 'timestamp'>,
): TimeCorrectionFact => ({ ...from, ...change, factId: `${activity.newFactIdPrefix}:${index}` });

/**
 * One activity of a session with breaks: a clock-in, breaks that start and
 * end inside it, and its clock-out. A fact names the activity it starts, a
 * clock-out the activity it ends. Only work, call-out or other non-break time
 * changes; the breaks keep their times and transitions, except where a
 * deletion leaves a break at the start or end of the session.
 *
 * - A reclassification or reallocation changes the fact that starts the
 *   activity and the clock-out that ends it; it never makes it a break.
 * - A split adds a clock-out and clock-in at the split time (`splitAt`), beside a break only in time
 *   from the clock (`isFromClock`).
 * - A deletion: `deleteSessionActivity`.
 *
 * Refused: a break itself, any other shape than such a session, and a deletion of time whose start or
 * end a break beside it holds (`withBreakBoundaries`), which would leave the break alone.
 */
function changeSessionActivity(input: {
  kind: Exclude<SubmitTimeCorrectionInput['kind'], 'edit' | 'reassign'>;
  session: TimeCorrectionFact[];
  named: number;
  proposed: TimeCorrectionSnapshot;
  newFactIdPrefix: string;
  end: string | null;
}): SessionChange {
  const { kind, session, proposed } = input;
  const whole = withBreakBoundaries(session, input.end);
  const startIndex = session[input.named]?.entryType === 'clock_out' ? input.named - 1 : input.named;
  const opening = session[startIndex];
  const closing = whole[startIndex + 1];
  if (!isSession(whole) || !opening || !closing || opening.entryType === 'break_start') {
    return REACHES_PAST_INTERVAL;
  }
  const activity = { session, startIndex, opening, closing, newFactIdPrefix: input.newFactIdPrefix };
  if (kind === 'split') {
    if (!isSession(session) && !isFromClock(opening.activity, opening.isManual)) return REACHES_PAST_INTERVAL;
    const split = splitTimeOf(opening, closing, proposed);
    return split.success
      ? { success: true, facts: splitAt(session, opening, split.at, input.newFactIdPrefix) }
      : split;
  }
  if (kind === 'delete') return deleteSessionActivity(activity);
  if (kind !== 'reclassify' && kind !== 'reallocate') return { success: false, error: 'invalid_shape' };
  if (kind === 'reclassify' && proposed.facts[0]?.activityKind === 'break') return REACHES_PAST_INTERVAL;
  const carriers = closing.entryType === 'clock_out' ? [startIndex, startIndex + 1] : [startIndex];
  const merged = mergeCorrectionProposal(
    kind,
    { schemaVersion: 1, facts: carriers.flatMap((index) => session[index] ?? []) },
    proposed,
  );
  if (!merged) return { success: false, error: 'activity_context_required' };
  return {
    success: true,
    facts: session.map((fact, index) => merged.facts[carriers.indexOf(index)] ?? fact),
  };
}

/**
 * A deletion of the first or last activity of a session also removes the
 * break that would then start or end it: the session starts when that break
 * ended, or ends when it began, with the activity before it. An activity
 * between two breaks is refused: without it, the time could be one long break
 * or two sessions. So is one whose break runs over midnight: the session would
 * keep an empty piece at 00:00, and the break's other day is another interval.
 * So is the first activity starting or the last ending at Berlin midnight: the
 * session may go on over midnight in another interval, with a break there.
 */
function deleteSessionActivity(activity: SessionActivity): SessionChange {
  const { session, startIndex, opening, closing } = activity;
  if (opening.entryType === 'clock_in') {
    const resume = session[startIndex + 2];
    // A break up to the clock-out, or up to midnight, leaves nothing of the session.
    const next = session[startIndex + 3];
    if (
      atMidnight(opening) ||
      resume?.entryType !== 'break_end' ||
      !next ||
      Date.parse(next.timestamp) <= Date.parse(resume.timestamp)
    ) {
      return REACHES_PAST_INTERVAL;
    }
    return {
      success: true,
      facts: [
        newSessionFact(activity, 0, resume, { entryType: 'clock_in', timestamp: resume.timestamp }),
        ...session.slice(startIndex + 3),
      ],
    };
  }
  return closing.entryType === 'clock_out' && canEndAtLastBreak(session)
    ? { success: true, facts: endAtLastBreak(session, activity.newFactIdPrefix) }
    : REACHES_PAST_INTERVAL;
}

/** Facts whose last session ends where its last break began (`canEndAtLastBreak`), with the activity before it. */
function endAtLastBreak(facts: readonly TimeCorrectionFact[], newFactIdPrefix: string): TimeCorrectionFact[] {
  const [previous, pause] = facts.slice(-4);
  if (!previous || !pause) return [...facts];
  return [
    ...facts.slice(0, -3),
    { ...previous, factId: `${newFactIdPrefix}:0`, entryType: 'clock_out', timestamp: pause.timestamp },
  ];
}

/**
 * The deletion of the live-captured part that ends a shift after a break: the last work or a final
 * break. The shift ends as `deleteSessionActivity` ends an approved correction. The correction holds
 * every part from the one that clocked in, so the new end never stands apart from its start. `parts`
 * are the session's up to the deleted one. Null when that part ends no such shift.
 */
export function endShiftBeforeLastPart<Part extends { facts: readonly TimeCorrectionFact[] }>(
  parts: readonly Part[],
  newFactIdPrefix: string,
): { changed: Part[]; before: TimeCorrectionFact[]; proposed: TimeCorrectionFact[] } | null {
  const changed = partsOfShiftEnd(parts);
  if (!changed) return null;
  const before = changed.flatMap(({ facts }) => facts);
  return { changed, before, proposed: endAtLastBreak(before, newFactIdPrefix) };
}
