import 'server-only';
import { keepEffectiveFacts } from '@/lib/time-corrections/person-corrections';
import { applyCorrectionFacts, correctionsReadFrom } from '@/lib/time-corrections/projection';
import { readRecordedTimeWindow } from '@/lib/time-corrections/recorded-time';
import { correctionDayOwner } from '@/lib/time-corrections/timeline-validation';
import { mapInWindows } from '@/lib/supabase/query-batches';
import type { AdminClient } from '@/lib/supabase/admin';
import { getLocalDayEnd, getLocalDayStart } from '@werkflow/domain/berlin';
import { entryBusinessDate } from './closed-period-dates';
import type { TimeEntry } from './types';
import { countingInOrder, validateDayEntrySequence } from './validation';
import type { TimeValidationFailure } from './validation-messages';
import { isInEntryWindow, windowReadEnd } from './work-sessions';

// The days that time entered by hand goes into: clocked, entered and corrected time together, as its
// sources hold it. A break that a correction made work stays a break here, so no other one lies in it.
// addManualEntry (manual-entry-staging.ts) and the approval (review-actions.ts) check new entries
// against them.

type DayWindow = {
  organizationId: string;
  userIds: string[];
  fromMs: number;
  toMs: number;
};

async function readWindow(
  admin: AdminClient,
  window: DayWindow,
  recordByUser?: ReadonlyMap<string, string>,
): Promise<TimeEntry[] | null> {
  const { organizationId, userIds, fromMs, toMs } = window;
  const from = new Date(fromMs).toISOString();
  const recorded = await readRecordedTimeWindow(admin, {
    organizationId,
    userIds,
    from,
    // The approval card follows a start corrected before midnight into the requested day.
    applicationsFrom: recordByUser ? correctionsReadFrom(from) : from,
    to: new Date(windowReadEnd(toMs)).toISOString(),
  });
  if (!recorded) return null;
  // A correction that gave their time to somebody else brings that person's entries along.
  const applications = recordByUser
    ? keepEffectiveFacts(recorded.applications, recordByUser)
    : recorded.applications;
  return applyCorrectionFacts(recorded.entries, applications, organizationId).filter(
    (entry) => isInEntryWindow(entry, { fromMs, toMs }) && userIds.includes(entry.userId),
  );
}

/**
 * One person's entries on the Berlin day of an instant; null when a read fails. Running time ends about now.
 */
export async function readRecordedDay(
  admin: AdminClient,
  scope: { organizationId: string; userId: string; day: Date },
): Promise<TimeEntry[] | null> {
  return readWindow(admin, {
    organizationId: scope.organizationId,
    userIds: [scope.userId],
    fromMs: getLocalDayStart(scope.day).getTime(),
    toMs: getLocalDayEnd(scope.day).getTime(),
  });
}

/**
 * The recorded entries of each day that holds one of the entries, for the people with an entry on that
 * day; null when a read fails. A selection may span months, so no read asks for the days between.
 */
export async function readDaysOfEntries(
  admin: AdminClient,
  organizationId: string,
  entries: readonly Pick<TimeEntry, 'userId' | 'entryType' | 'timestamp'>[],
  /** A personal view may use only the correction facts of the records those people hold. */
  recordByUser?: ReadonlyMap<string, string>,
): Promise<TimeEntry[] | null> {
  const windows = [...Map.groupBy(entries, entryBusinessDate).values()].flatMap((ofDay): DayWindow[] =>
    ofDay.slice(0, 1).map((entry) => ({
      organizationId,
      userIds: [...new Set(ofDay.map(({ userId }) => userId))],
      fromMs: getLocalDayStart(correctionDayOwner(entry)).getTime(),
      toMs: getLocalDayEnd(correctionDayOwner(entry)).getTime(),
    })),
  );
  const days = await mapInWindows(
    windows,
    (window) => readWindow(admin, window, recordByUser),
    (day) => day === null,
  );
  return days.includes(null) ? null : days.flatMap((day) => day ?? []);
}

/**
 * Whether a new break starts in live time that no correction covers. The Zeitkonto counts
 * that time by its segments, so the break would count beside it instead of within it.
 */
const breaksIntoLiveTime = (entry: TimeEntry, previous: TimeEntry | undefined): boolean =>
  entry.entryType === 'break_start' &&
  previous?.canonicalSegmentId !== undefined &&
  previous.correctionApplicationId === undefined;

/**
 * The rule that new entries break on one of their days, null when every day keeps its order. A day
 * that is out of order without them is not theirs to repair.
 */
export function faultOfNewEntries(
  entries: readonly TimeEntry[],
  newIds: ReadonlySet<string>,
): TimeValidationFailure | null {
  const days = Map.groupBy(entries, (entry) => `${entry.userId}:${entryBusinessDate(entry)}`);
  for (const day of days.values()) {
    const others = day.filter(({ id }) => !newIds.has(id));
    if (others.length === day.length || !validateDayEntrySequence(others, others).valid) continue;
    const result = validateDayEntrySequence(day, others);
    if (!result.valid) return result.failure;
    const inOrder = countingInOrder(day);
    const intoLive = inOrder.find(
      (entry, index) => newIds.has(entry.id) && breaksIntoLiveTime(entry, inOrder[index - 1]),
    );
    if (intoLive) return { error: 'sequence_break_start_not_working', at: intoLive.timestamp };
  }
  return null;
}
