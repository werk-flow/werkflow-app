import 'server-only';
import type { ActionFailure } from '@/lib/action-result';
import { loggedRead, logReadFailure } from '@/lib/data/read-request-cache';
import { addLocalDays, formatBerlinLocalDate } from '@werkflow/domain/berlin';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { readStampedDays, type StampedDay } from '@/lib/time-corrections/added-overlap-read';
import { readCorrectedSessions, type RecordedEntry } from '@/lib/time-corrections/corrected-sessions';
import { enteredTimeThatCounts } from '@/lib/time-corrections/entered-time';
import { getDayBounds } from './action-access';
import { entryBusinessDate } from './closed-period-dates';
import { toTimeEntries, type TimeEntry, type TimeEntryRow } from './types';

// What the checks of a direct change (entry-block-checks.ts) read: the days it
// touches, and whether a named job is the organization's. The action authorizes
// the caller first.

type Person = { organizationId: string; userId: string };

/** An entry as a change found it or leaves it. */
export type WrittenEntry = Pick<TimeEntry, 'timestamp' | 'entryType'>;

/** The complete entries of the person on the Berlin days, and the midnight that closes each; null when a read fails or overflows. */
async function readRecordedDays(
  admin: AdminClient,
  { organizationId, userId }: Person,
  days: readonly Date[],
): Promise<TimeEntryRow[] | null> {
  const results = await Promise.all(
    days.map((day) => {
      const { start, end } = getDayBounds(day);
      return readCompleteRows(
        (from, to) =>
          admin
            .from('time_entries')
            .select('*')
            .eq('user_id', userId)
            .eq('organization_id', organizationId)
            .gte('timestamp', start.toISOString())
            .lte('timestamp', end.toISOString())
            .order('timestamp', { ascending: false })
            .order('id')
            .range(from, to),
        LIST_ROW_CAP,
      );
    }),
  );
  const failed = results.find((result) => result.error)?.error;
  if (failed) logReadFailure('Error fetching user entries:', { code: failed.code });
  return failed ? null : results.flatMap((result) => result.data);
}

/** The time of a person on the days a direct change touches. */
type TouchedDays = {
  dates: ReadonlySet<string>;
  recorded: TimeEntry[];
  stampedDays: StampedDay[];
  period: (entries: readonly TimeEntry[]) => RecordedEntry[][];
  entered: ReturnType<typeof enteredTimeThatCounts>;
};

/** Reads the days the written entries count on, as they were and as they will be; null when a read fails or overflows. */
export async function readTouchedDays(
  admin: AdminClient,
  person: Person,
  written: readonly WrittenEntry[],
  withNeighbours = false,
): Promise<TouchedDays | null> {
  const dates = new Set(written.map(entryBusinessDate));
  // A clock-out at midnight lies on the next day and closes the day before.
  const readDates = new Set([...dates].flatMap((date) => [date, addLocalDays(date, 1)]));
  const context = withNeighbours
    ? new Set([...readDates, ...[...dates].map((date) => addLocalDays(date, -1))])
    : readDates;
  const days = [...context].sort().map((date) => new Date(`${date}T12:00:00.000Z`));
  const touched = (day: Date) => dates.has(formatBerlinLocalDate(day));
  const [rows, allDays] = await Promise.all([
    readRecordedDays(admin, person, days),
    readStampedDays(admin, { ...person, days: withNeighbours ? days : days.filter(touched) }),
  ]);
  if (!rows) return null;
  const stampedDays = allDays.filter((day) => touched(new Date(day.window.fromMs)));
  // The neighbouring days belong only to period pairing. Leave the existing day checks their original window.
  const { recorded = [], beside = [] } = Object.groupBy(toTimeEntries(rows), (entry) =>
    readDates.has(formatBerlinLocalDate(entry.timestamp)) ? 'recorded' : 'beside',
  );
  const handOvers = new Set(rows.filter((row) => row.operation_id != null).map((row) => row.id));
  // Never pair across a gap between the old and new dates.
  const ranges: (typeof allDays)[] = [];
  for (const day of allDays) {
    const range = ranges.at(-1);
    if (range?.at(-1)?.window.toMs === day.window.fromMs - 1) range.push(day);
    else ranges.push([day]);
  }
  const periods = ranges.map((range) => {
    const stamped = range.flatMap((day) => day.segments);
    const corrections = range.flatMap((day) => day.applications);
    const segments = [...new Map(stamped.map((item) => [item.segment.id, item])).values()];
    const applications = [...new Map(corrections.map((item) => [item.applicationId, item])).values()];
    const from = new Date(Math.min(...range.map((day) => day.window.fromMs)));
    const to = new Date(Math.max(...range.map((day) => day.window.toMs)) + 1);
    const userByEmployee = new Map(segments.map(({ segment }) => [segment.employeeRecordId, person.userId]));
    const window = { from, to, now: new Date() };
    return (entries: TimeEntry[]) =>
      readCorrectedSessions({
        segments,
        applications,
        organizationId: person.organizationId,
        olderEntries: entries.filter((entry) => !handOvers.has(entry.id)),
        handOvers: entries.filter((entry) => handOvers.has(entry.id)),
        userByEmployee,
        window,
      }).entries.filter((entry) => entry.userId === person.userId);
  });
  return {
    dates,
    period: (time) => periods.map((read) => read([...time, ...beside])),
    recorded,
    stampedDays,
    entered: enteredTimeThatCounts(person, stampedDays),
  };
}

/** A caller-supplied job must belong to the entry's organization before it is written; null when it does. */
export async function refuseForeignJob(
  admin: AdminClient,
  organizationId: string,
  jobId: string,
): Promise<ActionFailure | null> {
  const { data: job, error } = await loggedRead(
    'refuseForeignJob: jobs read failed',
    admin.from('jobs').select('id').eq('id', jobId).eq('organization_id', organizationId).maybeSingle(),
  );
  if (error) return { success: false, error: 'load_failed' };
  return job ? null : { success: false, error: 'job_not_found' };
}
