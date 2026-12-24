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
import { intervalMinutes, pairActivityIntervals } from '@/lib/time-tracking/activity-intervals';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';

// Property test (docs/technical/testing.md, "Property tests") of docs/features/time-tracking.md,
// "Corrections": a split changes no minute, and a half that gets another job takes its own minutes.

/** A finished live shift: work and breaks in any order, two works in a row being a switch. */
const shiftsWithBreaksArbitrary = fc.record({
  localDate: berlinDateArbitrary.filter((date) => date > '2020-01-01' && date < '2025-12-01'),
  start: fc.integer({ min: 0, max: 23 * 60 }),
  parts: fc.array(
    fc.record({
      isBreak: fc.boolean(),
      minutes: fc.integer({ min: 2, max: 240 }),
      becomesWork: fc.boolean(),
    }),
    { minLength: 1, maxLength: 6 },
  ),
  splits: fc.array(fc.tuple(fc.nat(), fc.nat()), { minLength: 1, maxLength: 3 }),
});

const OTHER_JOB = 'other-job';

/** The approved minutes of each kind of time, and those on the other job. */
function minutesPerKind(time: RecordedTime) {
  const minutes = { work: 0, break: 0, otherJob: 0 };
  for (const interval of pairActivityIntervals(effectiveEntries(time), new Date(time.now))) {
    if (interval.state !== 'closed') throw new Error('A finished shift has closed intervals only.');
    const length = intervalMinutes(interval);
    minutes[interval.start.entryType === 'break_start' ? 'break' : 'work'] += length;
    if (interval.start.jobId === OTHER_JOB) minutes.otherJob += length;
  }
  return minutes;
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
      const from = berlinMidnightMs(localDate) + start * MINUTE_MS;
      let until = from;
      const recorded = parts
        .filter(({ isBreak }, index) => !isBreak || !parts[index - 1]?.isBreak)
        .map((part) => {
          const startedAt = until;
          until += part.minutes * MINUTE_MS;
          return { ...part, startedAt, until };
        });
      const pieces = recorded.map(
        ({ isBreak, until: end }): Piece => ({ kind: isBreak ? 'break' : 'work', until: end }),
      );
      let time = liveShift('shift', from, pieces);
      // A corrected break beside the split work is work there, and still holds the boundary.
      for (const [index, { isBreak, becomesWork, startedAt }] of recorded.entries()) {
        if (!isBreak || !becomesWork) continue;
        const proposed = [boundary('break_start', startedAt, { activityKind: 'work' })];
        time = acceptedCorrection(time, { kind: 'reclassify', source: `shift-${index}`, proposed }).time;
      }
      const works = recorded.flatMap((part, index) => (part.isBreak ? [] : [{ ...part, index }]));
      const before = minutesPerKind(time);
      for (const [pick, place] of splits) {
        const work = works.length ? works.splice(pick % works.length, 1)[0] : undefined;
        if (!work) return;
        const splitAt = work.startedAt + (1 + (place % (work.minutes - 1))) * MINUTE_MS;
        const split = acceptedCorrection(time, {
          kind: 'split',
          source: `shift-${work.index}`,
          proposed: [
            boundary('clock_in', work.startedAt),
            boundary('clock_out', splitAt),
            boundary('clock_in', splitAt),
            boundary('clock_out', work.until),
          ],
        });
        time = split.time;
        expect(minutesPerKind(time)).toEqual(before);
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
        const midnight = snapshot.facts[second + 1]?.timestamp;
        const halfEnd = midnight === undefined ? work.until : Date.parse(midnight);
        expect(minutesPerKind(moved.time)).toEqual({ ...before, otherJob: (halfEnd - splitAt) / MINUTE_MS });
      }
    }),
  );
});
