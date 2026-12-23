import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  approved,
  boundary,
  candidateFor,
  effectiveEntries,
  liveShift,
  olderShift,
  refusalOf,
  together,
  type Candidate,
  type Piece,
  type RecordedTime,
} from '@/lib/testing/fixtures/recorded-days';
import { MINUTE_MS } from '@/lib/testing/time-correction-arbitraries';
import {
  entryBusinessDate,
  isEntryInClosedPeriod,
  type ClosedTimePeriod,
} from '@/lib/time-tracking/closed-period-dates';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import {
  canChooseEntryCorrectionKind,
  correctsTimeOnly,
  entrySplitIntervals,
  type SplitInterval,
} from './entry-source';
import { correctionFactIdOf } from './types';

// Property tests (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Corrections": the dialog offers a deletion, a split and a reassignment exactly where the server
// accepts it.

type Shift = { gap: number; pieces: { isBreak: boolean; seconds: number }[]; older: boolean };

// Mostly whole minutes, as typed; live capture also records seconds.
const secondsArbitrary = fc.oneof(
  fc.constant(30 * 60),
  fc.constantFrom(60, 90, 120),
  fc.integer({ min: 1, max: 300 }).map((minutes) => minutes * 60),
);
const shiftArbitrary: fc.Arbitrary<Shift> = fc.record({
  gap: fc.constantFrom(1, 30, 120),
  // A shift starts with work; two works in a row are a switch without a break, two breaks are one.
  pieces: fc
    .array(fc.record({ isBreak: fc.boolean(), seconds: secondsArbitrary }), { minLength: 1, maxLength: 5 })
    .map((pieces) =>
      pieces
        .map((piece, index) => (index === 0 ? { ...piece, isBreak: false } : piece))
        .filter((piece, index, all) => !piece.isBreak || !all[index - 1]?.isBreak),
    ),
  older: fc.nat(4).map((one) => one === 0),
});

/** One or two days of shifts near a midnight, the last of which may still run. */
const timeArbitrary = fc
  .record({
    localDate: berlinDateArbitrary.filter((date) => date > '2020-01-01' && date < '2025-12-01'),
    start: fc.oneof(fc.integer({ min: 0, max: 23 * 60 }), fc.integer({ min: 17 * 60, max: 23 * 60 })),
    shifts: fc.array(shiftArbitrary, { minLength: 1, maxLength: 2 }),
    second: fc.constantFrom(0, 0, 15),
    runs: fc.nat(4).map((one) => one === 0),
  })
  .map(({ localDate, start, second, shifts, runs }): RecordedTime => {
    let from = berlinMidnightMs(localDate) + start * MINUTE_MS + second * 1000;
    return together(
      ...shifts.map(({ gap, pieces, older }, index) => {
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
        return older ? olderShift(id, start, recorded) : liveShift(id, start, recorded, from);
      }),
    );
  });

const wide = { from: '2019-01-01T00:00:00.000Z', to: '2027-01-01T00:00:00.000Z' };

/** The source of an entry as a correction in these tests names it. */
function sourceOf(time: RecordedTime, entry: TimeEntry): string {
  const { correctionApplicationId: applied } = entry;
  if (!applied) return entry.canonicalSegmentId ?? entry.id;
  const facts = time.applications.find(({ applicationId }) => applicationId === applied)?.snapshot.facts;
  return `${applied}#${facts?.findIndex(({ factId }) => factId === correctionFactIdOf(entry))}`;
}

/** A correction as filed, when the checks and the database's rule for its sources accept it. */
function acceptedOf(time: RecordedTime, correction: Parameters<typeof candidateFor>[1]): Candidate | null {
  const filed = candidateFor(time, correction);
  const isApplied = filed?.application.sources.some(({ id }) =>
    time.applications.some(({ sources }) => sources.some((source) => source.id === id)),
  );
  return filed && !isApplied && refusalOf(time, filed) === null ? filed : null;
}

type Kind = 'delete' | 'split' | 'reassign';

function accepted(time: RecordedTime, entry: TimeEntry, kind: Kind, interval: SplitInterval | null) {
  const [start, end] = [interval?.start ?? entry, interval?.end ?? entry].map(({ timestamp }) =>
    Date.parse(timestamp),
  );
  if (start === undefined || end === undefined) throw new Error('An interval has two ends.');
  // The dialog names a time to the minute: the first one after the start fits when any does.
  const splitAt = (Math.floor(start / MINUTE_MS) + 1) * MINUTE_MS;
  // Whose day is free: the dialog cannot know what the chosen person recorded.
  const other = `other-${time.applications.length}`;
  const proposed = {
    delete: [],
    split: [
      boundary('clock_in', start),
      boundary('clock_out', splitAt),
      boundary('clock_in', splitAt),
      boundary('clock_out', end),
    ],
    reassign: [boundary(entry.entryType, start, { userId: other, employeeRecordId: `${other}-record` })],
  }[kind];
  return acceptedOf(time, { kind, source: sourceOf(time, entry), proposed });
}

/** The entry moved by a minute: a correction of any part of a shift, made before the next one. */
const movedByAMinute = (time: RecordedTime, entry: TimeEntry) =>
  acceptedOf(time, {
    kind: 'edit',
    source: sourceOf(time, entry),
    proposed: [boundary(entry.entryType, Date.parse(entry.timestamp) + MINUTE_MS)],
  });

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
    const startsInterval = entry.entryType === 'break_end' && interval?.start.id === entry.id;
    // „Zeit ändern“ alone: the dialog of such an entry offers no kind to choose.
    if (
      entry.correctionApplicationId &&
      (interval === undefined || correctsTimeOnly(entry)) &&
      !startsInterval
    )
      return [];
    // So does the start of corrected work that has no length left, which the server would also delete.
    const isEmptyStart = entries.some(
      ({ entryType, timestamp, correctionApplicationId }) =>
        entryType === 'break_start' &&
        timestamp === entry.timestamp &&
        correctionApplicationId === entry.correctionApplicationId,
    );
    if (entry.correctionApplicationId && entry.entryType === 'clock_in' && isEmptyStart) return [];
    return (['delete', 'split', 'reassign'] as const).flatMap((kind) => {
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
        fc.array(fc.tuple(fc.nat(), fc.boolean()), { maxLength: 2 }),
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
            const [place, moves] = pick;
            const possible = moves
              ? effectiveEntries(time)
              : choices.flatMap(({ filed }) => (filed ? [filed] : []));
            const drawn = possible[place % possible.length];
            const next = drawn && 'entryType' in drawn ? movedByAMinute(time, drawn) : drawn;
            if (next) time = approved(time, next);
          }
        },
      ),
    );
  });
});
