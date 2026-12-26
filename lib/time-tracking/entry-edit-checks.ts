import 'server-only';
import type { ActionFailure } from '@/lib/action-result';
import { loggedRead, logReadFailure } from '@/lib/data/read-request-cache';
import { formatBerlinLocalDate, getLocalDayEnd } from '@werkflow/domain/berlin';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { readStampedDays, type StampedDay } from '@/lib/time-corrections/added-overlap-read';
import { enteredTimeThatCounts } from '@/lib/time-corrections/entered-time';
import type { z } from '@/lib/zod';
import { getDayBounds } from './action-access';
import type { updateEntryInputSchema } from './action-schemas';
import { entryBusinessDate } from './closed-period-dates';
import { brokenDayRule, keptEntries } from './entry-block-rules';
import {
  toTimeEntries,
  toTimeEntry,
  type TimeEntry,
  type TimeEntryRow,
  type TimeValidationActionFailure,
} from './types';

// The checks updateEntry (entry-write-actions.ts) runs on an authorized edit
// before it writes: the day rules on the entry's day, and the organization of
// a named job. The block save reads the days and checks a job here too. The
// action authorizes the caller first.

type Person = { organizationId: string; userId: string };

/** An entry as a change found it or leaves it. */
export type WrittenEntry = Pick<TimeEntry, 'timestamp' | 'entryType'>;

/** The complete entries of the person on the Berlin days, and the midnight that closes each; null when a read fails or overflows. */
async function readRecordedDays(
  admin: AdminClient,
  { organizationId, userId }: Person,
  days: readonly Date[],
): Promise<TimeEntryRow[] | null> {
  // A clock-out at midnight lies on the next day and closes the day before.
  const datesRead = new Map(
    days
      .flatMap((day) => [day, new Date(getLocalDayEnd(day).getTime() + 1)])
      .map((day) => [formatBerlinLocalDate(day), day]),
  );
  const results = await Promise.all(
    [...datesRead.values()].map((day) => {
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
  entered: ReturnType<typeof enteredTimeThatCounts>;
};

/** Reads the days the written entries count on, as they were and as they will be; null when a read fails or overflows. */
export async function readTouchedDays(
  admin: AdminClient,
  person: Person,
  written: readonly WrittenEntry[],
): Promise<TouchedDays | null> {
  const dates = new Set(written.map(entryBusinessDate));
  const days = [...dates].map((date) => new Date(`${date}T12:00:00.000Z`));
  const [rows, stampedDays] = await Promise.all([
    readRecordedDays(admin, person, days),
    readStampedDays(admin, { ...person, days }),
  ]);
  if (!rows) return null;
  return {
    dates,
    recorded: toTimeEntries(rows),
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

/** The day rule or the job an edit of one entry's type or job breaks, or null when it may be written. */
export async function refuseEntryEdit(
  admin: AdminClient,
  row: TimeEntryRow,
  fields: z.infer<typeof updateEntryInputSchema>['fields'],
): Promise<TimeValidationActionFailure | ActionFailure | null> {
  const person = { organizationId: row.organization_id, userId: row.user_id };
  const entry = toTimeEntry(row);
  const edit = { changes: [{ id: entry.id, ...fields }], removedIds: [] };
  const days = await readTouchedDays(admin, person, [entry, ...keptEntries([entry], edit)]);
  if (!days) return { success: false, error: 'fetch_failed' };
  const { dates, recorded, entered } = days;
  if (entered.isReplaced(entry.id)) return { success: false, error: 'stale_version' };
  const stored = keptEntries(recorded, edit);
  const rule = brokenDayRule(edit, dates, {
    recorded: entered.counted(recorded),
    kept: entered.counted(stored),
    stored,
  });
  if (rule) return { success: false, ...rule };

  return fields.jobId ? refuseForeignJob(admin, person.organizationId, fields.jobId) : null;
}
