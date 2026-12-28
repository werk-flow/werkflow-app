import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { formatBerlinLocalDate, getLocalDayStart, isSameLocalDay } from './berlin';

// The rules of a recorded entry, in a package so that the phone app can read them too: which entries count, their order and
// the Berlin day each belongs to.

/** The entry types the time_entries.entry_type check constraint allows. */
export const TIME_ENTRY_TYPES = ['clock_in', 'clock_out', 'break_start', 'break_end'] as const;
export type TimeEntryType = (typeof TIME_ENTRY_TYPES)[number];
/** The database's `time_entry_status`; lib/time-tracking/recorded-entry-enums.test.ts holds them equal. */
export type RecordedEntryStatus = 'approved' | 'pending' | 'rejected' | 'pending_delete';

/** What the rules read of an entry; the web's `TimeEntry` carries more. */
export type RecordedTimeEntry = {
  id: string;
  userId: string;
  entryType: TimeEntryType;
  timestamp: string;
  jobId: string | null;
  status: RecordedEntryStatus;
  /** Absent on the phone, whose read already comes in this order: such a tie keeps the order it has. */
  createdAt?: string | undefined;
  activityKind?: TimeActivitySelection['kind'] | undefined;
};

type EffectiveEntryOptions = {
  referenceDate?: Date;
  sameLocalDayOnly?: boolean;
};

const MINUTE_MS = 60_000;

const boundaryOrder = { break_end: 0, clock_out: 1, clock_in: 2, break_start: 3 };

/** Touching intervals close before the next opens, independent of when a correction was approved. */
export function compareTimeEntries(
  left: Omit<RecordedTimeEntry, 'userId' | 'jobId' | 'status'>,
  right: Omit<RecordedTimeEntry, 'userId' | 'jobId' | 'status'>,
): number {
  const order =
    Date.parse(left.timestamp) - Date.parse(right.timestamp) ||
    boundaryOrder[left.entryType] - boundaryOrder[right.entryType];
  if (order || left.createdAt === undefined || right.createdAt === undefined) return order;
  return Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.id.localeCompare(right.id);
}

/** Whether the entry counts as time: neither a rejected one nor one whose deletion waits for approval. */
export function countsAsTime({ status }: Pick<RecordedTimeEntry, 'status'>): boolean {
  return status !== 'rejected' && status !== 'pending_delete';
}

/** Time entries in their canonical order (compareTimeEntries), as a new array. */
export function sortTimeEntries<Entry extends RecordedTimeEntry>(entries: readonly Entry[]): Entry[] {
  return [...entries].sort(compareTimeEntries);
}

export function getEffectiveTimeEntries<Entry extends RecordedTimeEntry>(
  entries: readonly Entry[],
  options?: EffectiveEntryOptions,
): Entry[] {
  const referenceDate = options?.referenceDate ?? new Date();

  return sortTimeEntries(
    entries.filter((entry) => {
      if (!countsAsTime(entry)) {
        return false;
      }

      const entryDate = new Date(entry.timestamp);
      if (entryDate.getTime() > referenceDate.getTime()) {
        return false;
      }

      if (options?.sameLocalDayOnly && !isSameLocalDay(entryDate, referenceDate)) {
        return false;
      }

      return true;
    }),
  );
}

/** Whether a boundary lies at a Berlin midnight. */
export const atMidnight = ({ timestamp }: Pick<RecordedTimeEntry, 'timestamp'>): boolean =>
  Date.parse(timestamp) === getLocalDayStart(new Date(timestamp)).getTime();

type BreakFact = Pick<RecordedTimeEntry, 'userId' | 'entryType' | 'timestamp'> & {
  activityKind?: RecordedTimeEntry['activityKind'] | null;
};

const opensBreak = (fact: BreakFact | undefined) =>
  fact?.entryType === 'break_start' || (fact?.entryType !== 'clock_out' && fact?.activityKind === 'break');

/**
 * A break in one correction can span midnight. Its clock-in and break start at 00:00 only continue it
 * when the last fact strictly before midnight opened a break. The clock-out at midnight can name either activity.
 */
export function continuesBreakAtMidnight(facts: readonly BreakFact[], index: number): boolean {
  const fact = facts[index];
  if (!fact || (fact.entryType !== 'clock_in' && fact.entryType !== 'break_start')) return false;
  const next = facts[index + 1];
  const at = Date.parse(fact.timestamp);
  return (
    (opensBreak(fact) || (next !== undefined && at === Date.parse(next.timestamp) && opensBreak(next))) &&
    atMidnight(fact) &&
    opensBreak(facts.findLast((other) => other.userId === fact.userId && Date.parse(other.timestamp) < at))
  );
}

/**
 * Whether the time an entry starts or continues is a break: a clock-in or break end that carries the
 * activity "break". Corrections store such time without a break start.
 */
export function goesOnAsBreak(entry: Pick<RecordedTimeEntry, 'entryType' | 'activityKind'>): boolean {
  return (
    entry.activityKind === 'break' && (entry.entryType === 'clock_in' || entry.entryType === 'break_end')
  );
}

/**
 * Whether a clock-in goes on with the work a break end resumed, instead of starting new time: it
 * lies at the break end or less than a minute after it, also across midnight. The former clock wrote
 * it a millisecond after the break end. Any later clock-in leaves the work before it without an end.
 */
export function resumesAtBreakEnd(
  previous: Pick<RecordedTimeEntry, 'entryType' | 'timestamp'> | null | undefined,
  entry: Pick<RecordedTimeEntry, 'entryType' | 'timestamp'>,
): boolean {
  if (previous?.entryType !== 'break_end' || entry.entryType !== 'clock_in') return false;
  const distance = Date.parse(entry.timestamp) - Date.parse(previous.timestamp);
  return distance >= 0 && distance < MINUTE_MS;
}

/** Whether the break end at the index hands over to the clock-in after it (`resumesAtBreakEnd`). */
export function isBreakEndFollowedByClockIn(
  entries: readonly Pick<RecordedTimeEntry, 'entryType' | 'timestamp'>[],
  index: number,
): boolean {
  const next = entries[index + 1];
  return next !== undefined && resumesAtBreakEnd(entries[index], next);
}

/**
 * The Europe/Berlin date a recorded entry belongs to. A closing entry at
 * exactly midnight still closes the day before, as the database's
 * closed-period guard counts it, and every pairing and day of the time
 * views counts it so too. lib/time-tracking/closed-period-dates.test.ts pins
 * the midnight cases.
 */
export function entryBusinessDate(entry: Pick<RecordedTimeEntry, 'timestamp' | 'entryType'>): string {
  const instant = new Date(entry.timestamp);
  const closesAtMidnight =
    (entry.entryType === 'clock_out' || entry.entryType === 'break_end') &&
    getLocalDayStart(instant).getTime() === instant.getTime();
  return formatBerlinLocalDate(closesAtMidnight ? new Date(instant.getTime() - 1) : instant);
}
