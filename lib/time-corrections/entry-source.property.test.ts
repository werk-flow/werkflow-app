import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  appliedFact,
  appliedFacts,
  approved,
  boundary,
  candidateFor,
  clockedOut,
  effectiveEntries,
  liveShift,
  olderShift,
  refusalOf,
  storedSplit,
  together,
  type Candidate,
  type Piece,
  type RecordedTime,
} from '@/lib/testing/fixtures/recorded-days';
import { MINUTE_MS, recordedEntry } from '@/lib/testing/time-correction-arbitraries';
import {
  entryBusinessDate,
  isEntryInClosedPeriod,
  type ClosedTimePeriod,
} from '@/lib/time-tracking/closed-period-dates';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { getLocalDayEnd } from '@werkflow/domain/berlin';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import {
  canChooseEntryCorrectionKind,
  correctsTimeOnly,
  entrySplitIntervals,
  recordedTypeOf,
  type SplitInterval,
} from './entry-source';
import { atMidnight } from './shift-end';
import { correctionFactIdOf } from './types';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Corrections": the dialog offers a deletion, a split and a reassignment exactly where the server
// accepts it.

type Shift = {
  gap: number;
  pieces: { isBreak: boolean; seconds: number }[];
  older: boolean;
  resumes: boolean;
};

// Mostly whole minutes, as typed; live capture also records seconds.
const secondsArbitrary = fc.oneof(
  fc.constant(30 * 60),
  fc.constantFrom(60, 90, 120),
  fc.integer({ min: 1, max: 300 }).map((minutes) => minutes * 60),
);
/** A forgotten clock: around the 24 and 48 hours that a correction and its two pieces may stay open. */
const forgottenSecondsArbitrary = fc.oneof(
  fc.integer({ min: 20 * 60, max: 75 * 60 }).map((minutes) => minutes * 60),
  fc
    .tuple(fc.constantFrom(24, 48), fc.integer({ min: -90, max: 90 * 60 }))
    .map(([hours, seconds]) => hours * 3600 + seconds),
);
const shiftArbitrary: fc.Arbitrary<Shift> = fc.record({
  gap: fc.constantFrom(1, 30, 120),
  // A shift starts with work; two works in a row are a switch without a break, two breaks are one.
  pieces: fc
    .array(
      fc.record({
        isBreak: fc.boolean(),
        seconds: fc.oneof(
          { arbitrary: secondsArbitrary, weight: 12 },
          { arbitrary: forgottenSecondsArbitrary, weight: 1 },
        ),
      }),
      { minLength: 1, maxLength: 5 },
    )
    .map((pieces) =>
      pieces
        .map((piece, index) => (index === 0 ? { ...piece, isBreak: false } : piece))
        .filter((piece, index, all) => !piece.isBreak || !all[index - 1]?.isBreak),
    ),
  older: fc.nat(4).map((one) => one === 0),
  resumes: fc.boolean(),
});

/** An older shift that clocks in again after each break, as time from before live capture may. */
function resumedShift(...shift: Parameters<typeof olderShift>): RecordedTime {
  const recorded = olderShift(...shift);
  const entries = recorded.entries.flatMap((entry, index, all) => {
    const goesOn = entry.entryType === 'break_end' && all[index + 1]?.timestamp !== entry.timestamp;
    return goesOn
      ? [entry, recordedEntry(`${entry.id}/resumed`, 'clock_in', Date.parse(entry.timestamp))]
      : [entry];
  });
  return { ...recorded, entries };
}

/** One or two days of shifts near a midnight, the last of which may still run. */
const timeArbitrary = fc
  .record({
    localDate: berlinDateArbitrary.filter((date) => date > '2020-01-01' && date < '2025-12-01'),
    start: fc.oneof(fc.integer({ min: 0, max: 23 * 60 }), fc.integer({ min: 17 * 60, max: 23 * 60 })),
    shifts: fc.array(shiftArbitrary, { minLength: 1, maxLength: 2 }),
    second: fc.constantFrom(0, 0, 15),
    runs: fc.nat(4).map((one) => one === 0),
    forgotten: fc.constantFrom<readonly Piece['kind'][]>([], [], ['work'], ['work', 'break', 'work']),
    resumes: fc.boolean(),
  })
  .map(({ localDate, start, second, shifts, runs, forgotten, resumes }): RecordedTime => {
    const midnight = berlinMidnightMs(localDate);
    let from = midnight + start * MINUTE_MS + second * 1000;
    // Older time of the day before, whose clock-out is missing.
    const dayBefore = midnight - 600 * MINUTE_MS;
    const unended = (resumes ? resumedShift : olderShift)(
      'forgotten',
      dayBefore,
      forgotten.map((kind, index) => ({ kind, until: dayBefore + (index + 1) * 30 * MINUTE_MS })),
    );
    return together(
      { ...unended, entries: unended.entries.slice(0, -1) },
      ...shifts.map(({ gap, pieces, older, resumes }, index) => {
        from += gap * MINUTE_MS;
        const start = from;
        const isRunning = runs && !older && index === shifts.length - 1;
        const recorded = pieces.map(({ isBreak, seconds }): Piece => {
          from += seconds * 1000;
          return { kind: isBreak ? 'break' : 'work', until: from };
        });
        const last = recorded.at(-1);
        if (isRunning && last) recorded[recorded.length - 1] = { ...last, until: null };
        const id = `shift${index}`;
        if (!older) return liveShift(id, start, recorded, from);
        return resumes ? resumedShift(id, start, recorded) : olderShift(id, start, recorded);
      }),
    );
  });

const wide = { from: '2019-01-01T00:00:00.000Z', to: '2027-01-01T00:00:00.000Z' };

/** The source of an entry as a correction in these tests names it. */
function sourceOf(time: RecordedTime, entry: TimeEntry): string {
  const { correctionApplicationId: applied } = entry;
  if (!applied) return entry.canonicalSegmentId ?? entry.id;
  const application = time.applications.find(({ applicationId }) => applicationId === applied);
  const facts = application ? appliedFacts(time, application) : [];
  return appliedFact(
    applied,
    facts.findIndex(({ factId }) => factId === correctionFactIdOf(entry)),
  );
}

/** A correction as filed, when the checks and the database's rule for its sources accept it. */
const acceptedOf = (time: RecordedTime, correction: Parameters<typeof candidateFor>[1]) =>
  acceptedCandidate(time, candidateFor(time, correction));

function acceptedCandidate(time: RecordedTime, filed: Candidate | null): Candidate | null {
  const isApplied = filed?.application.sources.some(({ id }) =>
    time.applications.some(({ sources }) => sources.some((source) => source.id === id)),
  );
  return filed && !isApplied && refusalOf(time, filed) === null ? filed : null;
}

type Kind = 'delete' | 'split' | 'reassign';

const sourceIdOf = (entry: TimeEntry) =>
  entry.correctionApplicationId ?? entry.canonicalSegmentId ?? entry.id;

/** From when to when an entry's source runs: the interval the dialog knows, else what is recorded. */
function boundsOf(time: RecordedTime, entry: TimeEntry, interval: SplitInterval | null) {
  const source = effectiveEntries(time).filter((row) => sourceIdOf(row) === sourceIdOf(entry));
  const [start, end] = [interval?.start ?? source[0], interval?.end ?? source.at(-1)];
  if (!start || !end) throw new Error('A source has entries.');
  return { start: Date.parse(start.timestamp), end: Date.parse(end.timestamp) };
}

function accepted(time: RecordedTime, entry: TimeEntry, kind: Kind, interval: SplitInterval | null) {
  const { start, end } = boundsOf(time, entry, interval);
  // Whose day is free: the dialog cannot know what the chosen person recorded.
  const other = `other-${time.applications.length}`;
  const answerTo = (proposed: ReturnType<typeof boundary>[]) =>
    acceptedOf(time, { kind, source: sourceOf(time, entry), proposed });
  if (kind === 'delete') return answerTo([]);
  if (kind === 'reassign')
    return answerTo([
      boundary(entry.entryType, Date.parse(entry.timestamp), {
        userId: other,
        employeeRecordId: `${other}-record`,
      }),
    ]);
  for (const splitAt of splitTimes(start, end)) {
    const answer = answerTo([
      boundary('clock_in', start),
      boundary('clock_out', splitAt),
      boundary('clock_in', splitAt),
      boundary('clock_out', end),
    ]);
    if (answer) return answer;
  }
  return null;
}

/**
 * The times to try a split at, to the minute as the dialog names them: the first one that leaves a
 * whole minute before it, which fits when any does, and for time over 24 hours the last one a day
 * after the start and each midnight.
 */
function splitTimes(start: number, end: number): number[] {
  const minuteOf = (instant: number) => Math.floor(instant / MINUTE_MS) * MINUTE_MS;
  const midnights: number[] = [];
  for (let at = start; at < end; at = midnights.at(-1) ?? end)
    midnights.push(getLocalDayEnd(new Date(at)).getTime() + 1);
  const later = end - start > 1440 * MINUTE_MS ? [minuteOf(start + 1440 * MINUTE_MS), ...midnights] : [];
  return [minuteOf(start + 2 * MINUTE_MS - 1), ...later].filter((at) => start < at && at < end);
}

/** The entry moved by a minute: a correction of any part of a shift, made before the next one. */
const movedByAMinute = (time: RecordedTime, entry: TimeEntry) =>
  acceptedOf(time, {
    kind: 'edit',
    source: sourceOf(time, entry),
    proposed: [boundary(entry.entryType, Date.parse(entry.timestamp) + MINUTE_MS)],
  });

/** A recorded break made work or a call-out, which leaves every later choice as it was. */
const breakWas = (time: RecordedTime, entry: TimeEntry, activityKind: 'work' | 'callout') =>
  acceptedOf(time, {
    kind: 'reclassify',
    source: sourceOf(time, entry),
    proposed: [boundary('break_start', Date.parse(entry.timestamp), { activityKind })],
  });

/** The running activity split at its first full minute, as a request stored before #1297 could hold it. */
function firstPartEnded(time: RecordedTime): Candidate | null {
  const running = effectiveEntries(time).find(({ isRunning }) => isRunning);
  if (!running?.canonicalSegmentId || running.entryType === 'break_start') return null;
  const start = Date.parse(running.timestamp);
  const splitAt = (Math.floor(start / MINUTE_MS) + 1) * MINUTE_MS;
  const split = storedSplit(time, running.canonicalSegmentId, [
    boundary(running.entryType, start),
    boundary('clock_out', splitAt),
    boundary('clock_in', splitAt),
  ]);
  return acceptedCandidate(time, split);
}

/** What the dialog of each entry in the history offers, and whether the server accepts it. */
function choicesOf(time: RecordedTime, closedPeriods: readonly ClosedTimePeriod[]) {
  const entries = effectiveEntries(time);
  const intervals = entrySplitIntervals(entries, wide);
  // The entries of one clock segment name one source, so the server answers them once.
  const answers = new Map<string, Candidate | null>();
  const answerOf = (entry: TimeEntry, kind: Kind, interval: SplitInterval | null) => {
    const key = `${kind} ${sourceOf(time, entry)} ${interval?.start.id}`;
    const answer = answers.has(key) ? answers.get(key) : accepted(time, entry, kind, interval);
    answers.set(key, answer ?? null);
    return answer ?? null;
  };
  return entries.flatMap((entry) => {
    const interval = intervals.get(entry.id);
    const startsInterval = recordedTypeOf(entry) === 'break_end' && interval?.start.id === entry.id;
    // „Zeit ändern“ alone: the dialog of such an entry offers no kind to choose.
    if (
      entry.correctionApplicationId &&
      (interval === undefined || correctsTimeOnly(entry)) &&
      !startsInterval
    ) {
      // Rightly so: the activity it starts, if any, takes no split.
      const isStart = entry.entryType === 'clock_in' || entry.entryType === 'break_end';
      const later = entries.slice(entries.indexOf(entry) + 1);
      const end = later.find((row) => sourceIdOf(row) === sourceIdOf(entry));
      if (!isStart || !end) return [];
      const activity = { start: entry, end, canDelete: false, canReassign: false };
      return [
        { entry, kind: 'split' as const, isOffered: false, filed: accepted(time, entry, 'split', activity) },
      ];
    }
    // The start of corrected work that has no length left offers no deletion, which the server would take.
    const isEmptyStart = entries.some(
      ({ entryType, timestamp, correctionApplicationId }) =>
        entry.correctionApplicationId !== undefined &&
        entryType === 'break_start' &&
        timestamp === entry.timestamp &&
        correctionApplicationId === entry.correctionApplicationId,
    );
    return (['delete', 'split', 'reassign'] as const).flatMap((kind) => {
      if (kind === 'delete' && entry.entryType === 'clock_in' && isEmptyStart) return [];
      // The end shown for a corrected break is held by the activity after it, whose own start offers the split.
      if (kind === 'split' && entry.entryType === 'clock_out' && recordedTypeOf(entry) !== 'clock_out')
        return [];
      // Recorded time that starts or ends at midnight offers no split, since it may go on there.
      const { start, end } = boundsOf(time, entry, interval ?? null);
      if (kind === 'split' && !interval && [start, end].some(isMidnight)) return [];
      // A whole correction moves to another person from its first or last entry, not from inside it.
      if (kind === 'reassign' && startsInterval && entry.correctionApplicationId) return [];
      const history = { entries, range: wide, closedPeriods };
      const isOffered = canChooseEntryCorrectionKind(entry, interval ?? null, true, kind, history);
      const answer = answerOf(entry, kind, interval ?? null);
      // The dialog marks the times of a split in a closed month, and offers the other two only outside it.
      const isClosed =
        kind !== 'split' && answer?.before.some((fact) => isEntryInClosedPeriod(fact, closedPeriods));
      return [{ entry, kind, isOffered, filed: isClosed ? null : answer }];
    });
  });
}

const isMidnight = (instant: number) => atMidnight({ timestamp: new Date(instant).toISOString() });

const describeTime = (time: RecordedTime) =>
  effectiveEntries(time).map(
    ({ entryType, timestamp, userId, correctionApplicationId, canonicalSegmentId, isRunning }) =>
      `${timestamp} ${entryType} ${userId} ${correctionApplicationId ?? canonicalSegmentId ?? 'older'}${isRunning ? ' runs' : ''}`,
  );

describe('What the correction dialog offers', () => {
  test('is what the server accepts, also after corrections of the same time', () => {
    fc.assert(
      fc.property(
        timeArbitrary,
        fc.array(
          fc.tuple(
            fc.nat(),
            fc.constantFrom(
              'choice',
              'choice',
              'move',
              'move',
              'no break',
              'no break',
              'first part',
              'clock out',
            ),
          ),
          {
            maxLength: 3,
          },
        ),
        fc.boolean(),
        (recorded, picks, closesFirstDay) => {
          let time = recorded;
          const [first] = effectiveEntries(recorded).map(entryBusinessDate);
          const closed = closesFirstDay && first ? [{ startDate: first, endDate: first }] : [];
          for (const pick of [...picks, null]) {
            const choices = choicesOf(time, closed);
            const wrong = choices.filter(({ isOffered, filed }) => isOffered !== (filed !== null));
            if (wrong.length)
              expect({
                time: describeTime(time),
                wrong: wrong.map(({ entry, kind, isOffered }) => ({ on: entry.id, kind, isOffered })),
              }).toEqual({ time: describeTime(time), wrong: [] });
            if (!pick) return;
            const [place, step] = pick;
            if (step === 'clock out') {
              time = clockedOut({ ...time, now: time.now + 300 * MINUTE_MS });
              continue;
            }
            if (step === 'no break') {
              const breaks = effectiveEntries(time).filter(
                ({ entryType, sourceKind }) =>
                  entryType === 'break_start' && sourceKind === 'canonical_segment',
              );
              const chosen = breaks[place % breaks.length];
              const next = chosen && breakWas(time, chosen, place % 2 ? 'work' : 'callout');
              if (next) time = approved(time, next);
              continue;
            }
            const possible =
              step === 'move'
                ? effectiveEntries(time)
                : choices.flatMap(({ filed }) => (filed ? [filed] : []));
            const drawn = possible[place % possible.length];
            const chosen = drawn && 'entryType' in drawn ? movedByAMinute(time, drawn) : drawn;
            const next = step === 'first part' ? firstPartEnded(time) : chosen;
            if (next) time = approved(time, next);
          }
        },
      ),
    );
  });
});
