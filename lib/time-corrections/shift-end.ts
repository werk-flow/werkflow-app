import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import { UNUSUALLY_LONG_SESSION_MS } from '@/lib/time-tracking/segments';
import { isMomentary } from '@werkflow/domain/activity-intervals';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { getLocalDayEnd, getLocalDayStart } from '@werkflow/domain/berlin';
import type { TimeCorrectionFact } from './types';

// The shape of a shift, how long its time may stay open and where a deletion may end it: the server
// decides by it (merge-proposal.ts, timeline-validation.ts), and the dialog offers by it (entry-source.ts).

type Boundary = Pick<TimeCorrectionFact, 'entryType' | 'timestamp'>;

/** Whether a boundary lies at a Berlin midnight. */
export const atMidnight = ({ timestamp }: Pick<Boundary, 'timestamp'>): boolean =>
  Date.parse(timestamp) === getLocalDayStart(new Date(timestamp)).getTime();

/**
 * Whether proposed time from `open` to `close` is too long to stay open: more than 24 hours. Time
 * inside one Berlin day never is, also on the 25-hour day of the autumn clock change.
 */
export const isOpenTooLong = (open: Boundary, close: Boundary): boolean =>
  Date.parse(close.timestamp) - Date.parse(open.timestamp) > UNUSUALLY_LONG_SESSION_MS &&
  entryBusinessDate(open) !== entryBusinessDate(close);

/**
 * Whether time from `start` to `end` can be split at `at`: it lies between them, and the pieces beside
 * it, cut at midnight as they are stored, are long enough for a job to count them (`isMomentary`).
 */
export function canSplitAt(start: Date, at: Date, end: Date): boolean {
  const from = Math.max(start.getTime(), getLocalDayStart(new Date(at.getTime() - 1)).getTime());
  const to = Math.min(end.getTime(), getLocalDayEnd(at).getTime() + 1);
  const split = at.toISOString();
  return !isMomentary(new Date(from).toISOString(), split) && !isMomentary(split, new Date(to).toISOString());
}

/**
 * Whether the clock recorded the time that a stored boundary opens, also after corrections: a live one
 * alone names its activity in full and was not entered by hand. Beside a break only such time splits:
 * a direct change can still move an entered break, and no check of the split would see it.
 */
export const isFromClock = (activity: TimeActivitySelection | undefined, isManual: boolean): boolean =>
  activity !== undefined && !isManual;

/** A whole session: a clock-in, breaks that start and end inside it, and its clock-out. */
export function isSession(facts: readonly Pick<Boundary, 'entryType'>[]): boolean {
  return (
    facts[0]?.entryType === 'clock_in' &&
    facts.at(-1)?.entryType === 'clock_out' &&
    facts
      .slice(1, -1)
      .every((fact, index) => fact.entryType === (index % 2 === 0 ? 'break_start' : 'break_end'))
  );
}

/**
 * The break start that ends an activity whose source stores no end: work before a break ends where the
 * break starts, and only the break holds that boundary. `entries` are one person's approved ones as
 * their sources hold them, in time order, and `last` is the source's last one.
 */
export function breakThatEnds<Entry extends Boundary>(
  entries: readonly Entry[],
  last: Entry,
): Entry | undefined {
  const next = entries[entries.indexOf(last) + 1];
  return next?.entryType === 'break_start' && entryBusinessDate(next) === entryBusinessDate(last)
    ? next
    : undefined;
}

/**
 * Facts with the boundaries that a break beside them holds: work after a break starts where the break
 * ends, and work before one ends at `end` (`breakThatEnds`). Facts that hold both stay as they are.
 */
export function withBreakBoundaries<Fact extends Boundary>(
  facts: readonly Fact[],
  end: string | null,
): Fact[] {
  const [first, ...rest] = facts;
  const last = facts.at(-1);
  if (!first || !last) return [];
  return [
    first.entryType === 'break_end' ? { ...first, entryType: 'clock_in' } : first,
    ...rest,
    ...(end !== null && last.entryType !== 'clock_out'
      ? [{ ...last, entryType: 'clock_out' as const, timestamp: end }]
      : []),
  ];
}

/**
 * Whether a session can end where its last break began, without what follows. Its new end is not
 * clear when it ended at midnight, since it may go on there in another interval, and when no time
 * lies before the break, as after a break that runs on over midnight.
 */
export function canEndAtLastBreak(session: readonly Boundary[]): boolean {
  const [previous, pause, , closing] = session.slice(-4);
  return (
    isSession(session) &&
    previous !== undefined &&
    pause?.entryType === 'break_start' &&
    closing !== undefined &&
    !atMidnight(closing) &&
    Date.parse(previous.timestamp) < Date.parse(pause.timestamp)
  );
}

/**
 * The parts of a live shift that change when its last part goes: the ones from the part that clocked
 * in to the deleted one, the last of `parts`. Each part holds its own boundaries, in time order. The
 * last work after a break and a final break also hold the shift's clock-out. Null when the deleted
 * part is no such end, runs over midnight, or leaves no clear new end (`canEndAtLastBreak`).
 */
export function partsOfShiftEnd<Part extends { facts: readonly Boundary[] }>(
  parts: readonly Part[],
): Part[] | null {
  const deleted = parts.at(-1)?.facts.map(({ entryType }) => entryType);
  if (deleted?.join() !== 'break_end,clock_out' && deleted?.join() !== 'break_start,break_end,clock_out')
    return null;
  const changed = parts.slice(parts.findLastIndex(({ facts }) => facts[0]?.entryType === 'clock_in'));
  const facts = changed.flatMap((part) => part.facts);
  // A part that runs over midnight clocks in again at 00:00, where the last session starts.
  const session = facts.slice(facts.findLastIndex(({ entryType }) => entryType === 'clock_in'));
  return canEndAtLastBreak(session) ? changed : null;
}
