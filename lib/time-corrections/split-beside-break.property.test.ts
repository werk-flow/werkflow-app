import { expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  appliedFact,
  approved,
  boundary,
  candidateFor,
  effectiveEntries,
  liveShift,
  refusalOf,
  type Piece,
  type RecordedTime,
} from '@/lib/testing/fixtures/recorded-days';
import { MINUTE_MS } from '@/lib/testing/time-correction-arbitraries';
import { jobActivityIntervals } from '@/lib/time-tracking/activity-intervals';
import { intervalMinutes, pairActivityIntervals } from '@werkflow/domain/activity-intervals';
import { getLocalDayEnd } from '@werkflow/domain/berlin';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Corrections": a split changes no minute, and a half that gets another job takes its own minutes.
// What must count is read from the drawn day alone.

/** A finished live shift, to the second: work and breaks in any order, two works in a row being a switch. */
const shiftsWithBreaksArbitrary = fc.record({
  localDate: berlinDateArbitrary.filter((date) => date > '2020-01-01' && date < '2025-12-01'),
  start: fc.integer({ min: 0, max: 23 * 3600 }),
  parts: fc.array(
    fc.record({
      isBreak: fc.boolean(),
      seconds: fc.oneof(fc.integer({ min: 60, max: 300 }), fc.integer({ min: 60, max: 4 * 3600 })),
      becomesWork: fc.boolean(),
    }),
    { minLength: 1, maxLength: 6 },
  ),
  splits: fc.array(fc.tuple(fc.nat(), fc.nat()), { minLength: 1, maxLength: 3 }),
});

const OTHER_JOB = 'other-job';

type Span = { from: number; until: number };

/** A span as the days hold it, cut at each Berlin midnight. */
function perDay({ from, until }: Span): Span[] {
  const midnight = getLocalDayEnd(new Date(from)).getTime() + 1;
  return midnight < until
    ? [{ from, until: midnight }, ...perDay({ from: midnight, until })]
    : [{ from, until }];
}

const minutesOf = (spans: readonly Span[]) =>
  spans.reduce((sum, { from, until }) => sum + (until - from), 0) / MINUTE_MS;
const isLongEnough = ({ from, until }: Span) => until - from >= MINUTE_MS;

/** The approved minutes of each kind of time, and those that the other job counts. */
function countedMinutes(time: RecordedTime) {
  const minutes = { work: 0, break: 0 };
  const entries = effectiveEntries(time);
  for (const interval of pairActivityIntervals(entries, new Date(time.now))) {
    if (interval.state !== 'closed') throw new Error('A finished shift has closed intervals only.');
    minutes[interval.start.entryType === 'break_start' ? 'break' : 'work'] += intervalMinutes(interval);
  }
  const otherJob = jobActivityIntervals(entries, OTHER_JOB, new Date(time.now)).reduce(
    (sum, interval) => sum + (interval.state === 'closed' ? intervalMinutes(interval) : NaN),
    0,
  );
  return Object.values({ ...minutes, otherJob }).map((value) => Math.round(value * 60));
}

/** The time with a correction filed and approved, which every rule must accept. */
function acceptedCorrection(time: RecordedTime, correction: Parameters<typeof candidateFor>[1]) {
  const candidate = candidateFor(time, correction);
  if (!candidate) throw new Error(`refused: ${JSON.stringify(correction)}`);
  expect(refusalOf(time, candidate)).toBeNull();
  return { time: approved(time, candidate), candidate };
}

test('splits of any work of a shift change no minute, and one half takes its minutes to another job', () => {
  fc.assert(
    fc.property(shiftsWithBreaksArbitrary, ({ localDate, start, parts, splits }) => {
      const from = berlinMidnightMs(localDate) + start * 1000;
      let until = from;
      const recorded = parts
        .filter(({ isBreak }, index) => !isBreak || !parts[index - 1]?.isBreak)
        .map((part) => {
          const startedAt = until;
          until += part.seconds * 1000;
          return { ...part, from: startedAt, until };
        });
      const pieces = recorded.map(
        ({ isBreak, until: end }): Piece => ({ kind: isBreak ? 'break' : 'work', until: end }),
      );
      let time = liveShift('shift', from, pieces);
      // A corrected break beside the split work is work there, and still holds the boundary.
      for (const [index, { isBreak, becomesWork, from: startedAt }] of recorded.entries()) {
        if (!isBreak || !becomesWork) continue;
        const proposed = [boundary('break_start', startedAt, { activityKind: 'work' })];
        time = acceptedCorrection(time, { kind: 'reclassify', source: `shift-${index}`, proposed }).time;
      }
      const secondsOf = (spans: readonly Span[]) => Math.round(minutesOf(spans) * 60);
      const rest = recorded.filter(({ isBreak, becomesWork }) => isBreak && !becomesWork);
      const day = [secondsOf(recorded) - secondsOf(rest), secondsOf(rest)];
      expect(countedMinutes(time)).toEqual([...day, 0]);
      const works = recorded.flatMap((part, index) => (part.isBreak ? [] : [{ ...part, index }]));
      for (const [pick, place] of splits) {
        const work = works.length ? works.splice(pick % works.length, 1)[0] : undefined;
        if (!work) return;
        const first = Math.ceil(work.from / MINUTE_MS);
        const splitAt = (first + (place % (Math.floor(work.until / MINUTE_MS) - first + 1))) * MINUTE_MS;
        const correction = {
          kind: 'split' as const,
          source: `shift-${work.index}`,
          proposed: [
            boundary('clock_in', work.from),
            boundary('clock_out', splitAt),
            boundary('clock_in', splitAt),
            boundary('clock_out', work.until),
          ],
        };
        // The pieces that meet at the split time are the ones it makes; a job counts none under a minute.
        const beside = [
          perDay({ from: work.from, until: splitAt }).at(-1),
          perDay({ from: splitAt, until: work.until })[0],
        ];
        if (!beside.every((piece) => piece && isLongEnough(piece))) {
          expect(candidateFor(time, correction)).toBeNull();
          continue;
        }
        const split = acceptedCorrection(time, correction);
        time = split.time;
        expect(countedMinutes(time)).toEqual([...day, 0]);
        const { applicationId, snapshot } = split.candidate.application;
        const second = snapshot.facts.findIndex(
          ({ entryType, timestamp }) => entryType === 'clock_in' && Date.parse(timestamp) === splitAt,
        );
        const moved = acceptedCorrection(time, {
          kind: 'reallocate',
          source: appliedFact(applicationId, second),
          proposed: [boundary('clock_in', splitAt, { jobId: OTHER_JOB, activityKind: 'work' })],
        });
        // Over midnight the correction names the part of one day.
        const half = perDay({ from: splitAt, until: work.until }).slice(0, 1);
        expect(countedMinutes(moved.time)).toEqual([...day, secondsOf(half)]);
      }
    }),
  );
});
