import fc from 'fast-check';
import { MINUTE_MS } from '@/lib/testing/time-correction-arbitraries';
import { berlinDateArbitrary, berlinMidnightMs } from '@werkflow/domain/fixtures/berlin-arbitraries';
import {
  approved,
  boundary,
  candidateFor,
  liveShift,
  olderShift,
  refusalOf,
  type Piece,
  type RecordedTime,
} from './recorded-days';

// Shifts whose breaks corrections made work or a call-out, for the property tests of what they then
// count (lib/time-corrections) and of what the dialog of the history sends for them (lib/ui).

export type Activity = 'work' | 'callout' | 'break';

/** A shift of work and breaks in turn, each with what a correction makes of it, a break only. */
export const correctedShiftArbitrary = fc.record({
  localDate: berlinDateArbitrary.filter((date) => date > '2020-01-01' && date < '2025-12-01'),
  start: fc.integer({ min: 0, max: 23 * 60 }),
  startsWithBreak: fc.boolean(),
  parts: fc.array(
    fc.record({
      minutes: fc.integer({ min: 1, max: 240 }),
      becomes: fc.constantFrom<Activity>('break', 'work', 'callout'),
    }),
    { minLength: 1, maxLength: 6 },
  ),
  capture: fc.constantFrom('live', 'live', 'still running', 'older'),
});

type CorrectedShift = typeof correctedShiftArbitrary extends fc.Arbitrary<infer Shift> ? Shift : never;

/** The source that a correction of the break at `index` names. */
function sourceOf(time: RecordedTime, index: number, startedAt: number): string | undefined {
  const isSource = ({ entryType, timestamp }: (typeof time.entries)[number]) =>
    entryType === 'break_start' && Date.parse(timestamp) === startedAt;
  return time.segments[index]?.id ?? time.entries.find(isSource)?.id;
}

/** What each part of a shift counts as, and from when to when. */
type CountedShift = {
  time: RecordedTime;
  expected: { kind: Activity; startedAt: number; until: number }[];
};

/** The shift with its corrections approved, and what each of its parts then counts as. */
export function correctedShift(
  { localDate, start, startsWithBreak, parts, capture }: CorrectedShift,
  id: string = 'shift',
): CountedShift {
  const from = berlinMidnightMs(localDate) + start * MINUTE_MS;
  // Each older entry is a source of its own, so a break over midnight there is two.
  const length = parts.reduce((sum, { minutes }) => sum + minutes, 0);
  fc.pre(capture !== 'older' || start + length < 22 * 60);
  let until = from;
  const recorded = parts.map(({ minutes, becomes }, index) => {
    const startedAt = until;
    until += minutes * MINUTE_MS;
    const isBreak = (index % 2 === 0) === startsWithBreak;
    return { kind: isBreak ? ('break' as const) : ('work' as const), becomes, startedAt, until };
  });
  const pieces = recorded.map(({ kind, until: end }, index): Piece => {
    const runs = capture === 'still running' && index === recorded.length - 1;
    return { kind, until: runs ? null : end };
  });
  let time = capture === 'older' ? olderShift(id, from, pieces) : liveShift(id, from, pieces, until);
  const expected = recorded.map(({ kind, becomes, startedAt, until: end }, index) => {
    const source = kind === 'break' && becomes !== 'break' ? sourceOf(time, index, startedAt) : undefined;
    const candidate =
      source === undefined
        ? null
        : candidateFor(time, {
            kind: 'reclassify',
            source,
            proposed: [boundary('break_start', startedAt, { activityKind: becomes })],
          });
    const isApproved = candidate !== null && refusalOf(time, candidate) === null;
    if (isApproved) time = approved(time, candidate);
    return { kind: isApproved ? becomes : kind, startedAt, until: end };
  });
  // Every corrected break of live capture is accepted.
  if (
    capture !== 'older' &&
    expected.some(({ kind }, index) => kind === 'break' && recorded[index]?.becomes !== 'break')
  )
    throw new Error('A correction of a live break was refused.');
  return { time, expected };
}
