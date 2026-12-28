import { formatEmployeeRecordName } from '@/lib/personnel/types';
import { earliestOpeningDate } from '@/lib/time-accounts/opening-dates';
import { getBusinessTodayIso, resolveBerlinWallTime } from '@werkflow/domain/berlin';
import { z } from '@/lib/zod';
import { Constants } from '@werkflow/database-types';
import { uuidSchema } from '@/lib/validation/uuid';

// Input schemas of the time-tracking Server Actions (entry-write-actions.ts,
// entry-block-actions.ts, entry-read-actions.ts, review-actions.ts). Every
// argument arrives from the network unchecked; each action parses it here
// before its first use and answers `invalid_input` when it does not fit.

/** Upper bound of ids one action call carries; batches above it are not a UI path. */
const ID_LIST_LIMIT = 5000;

const timestampSchema = z
  .string()
  .max(64)
  .refine((value) => Number.isFinite(Date.parse(value)));

/** An instant, never a bare day or wall time, which each zone reads differently. */
const instantSchema = z.iso.datetime({ offset: true }).max(64);

// Take one Berlin cutoff per write. Older instants already on record may stay or be removed.
export function recordingTimeLimit(): (timestamp: string) => boolean {
  const firstDay = earliestOpeningDate(getBusinessTodayIso());
  const midnight = resolveBerlinWallTime(`${firstDay}T00:00`);
  if (!midnight) throw new Error('invalid_berlin_midnight');
  const earliest = midnight.instant.getTime();
  return (timestamp) => Date.parse(timestamp) < earliest;
}

const entryTypeSchema = z.enum(['clock_in', 'clock_out', 'break_start', 'break_end']);

export const addManualEntryInputSchema = z.object({
  organizationId: uuidSchema,
  // Normalized once, for every check behind it.
  targetUserId: uuidSchema.toLowerCase(),
  entries: z
    .array(
      z.object({ entryType: entryTypeSchema.extract(['clock_in', 'clock_out']), timestamp: timestampSchema }),
    )
    .min(1)
    .max(2)
    .refine(
      (entries) =>
        entries.length === 1 ||
        (entries[0]?.entryType === 'clock_in' && entries[1]?.entryType === 'clock_out'),
    ),
  jobId: uuidSchema.optional(),
});

export const reviewEntriesInputSchema = z.object({
  entryIds: z.array(uuidSchema).max(ID_LIST_LIMIT),
  decision: z.enum(['approved', 'rejected']),
});

/** Entries, changes or new breaks of one recorded block; a block with more is not a UI path. */
const BLOCK_LIMIT = 200;

/** A recorded block as the person saw it, and what the save changes in it. */
const entryBlockInputSchema = z.object({
  organizationId: uuidSchema,
  userId: uuidSchema,
  entries: z
    .array(z.object({ id: uuidSchema, version: instantSchema }))
    .min(1)
    .max(BLOCK_LIMIT),
  changes: z
    .array(
      z.object({
        id: uuidSchema,
        timestamp: instantSchema.optional(),
        entryType: entryTypeSchema.optional(),
        jobId: uuidSchema.nullable().optional(),
      }),
    )
    .max(BLOCK_LIMIT),
  addedBreaks: z.array(z.object({ start: instantSchema, end: instantSchema })).max(BLOCK_LIMIT),
  removedIds: z.array(uuidSchema).max(BLOCK_LIMIT),
});

// Only removing the last break can change a type in the calendar. A deletion
// computes its own conversions on the server, including starts of adjacent work.
export const saveEntryBlockInputSchema = entryBlockInputSchema.refine(({ changes, removedIds }) => {
  const conversions = changes.filter((change) => change.entryType !== undefined);
  const [end] = conversions;
  return (
    !end ||
    (conversions.length === 1 &&
      end.entryType === 'clock_out' &&
      end.jobId === null &&
      removedIds.length > 0 &&
      !removedIds.includes(end.id))
  );
});

/** The recorded block to delete, as the person saw it. */
export const deleteEntryBlockInputSchema = entryBlockInputSchema.pick({
  organizationId: true,
  userId: true,
  entries: true,
});

export const getTimeEntriesInputSchema = z.object({
  organizationId: uuidSchema,
  from: instantSchema,
  to: instantSchema,
  userId: uuidSchema.optional(),
  status: z.enum(Constants.public.Enums.time_entry_status).optional(),
});

export const timeEntryAuditInputSchema = getTimeEntriesInputSchema.omit({ status: true });

const auditName = z
  .object({ first_name: z.string().nullable(), last_name: z.string().nullable() })
  .transform(({ first_name, last_name }) =>
    first_name || last_name ? formatEmployeeRecordName({ firstName: first_name, lastName: last_name }) : null,
  )
  .nullable();

/** The entry state before or after a direct change. */
const auditedEntryStateSchema = z.object({
  entry_type: entryTypeSchema,
  timestamp: z.string(),
  job_id: uuidSchema.nullable(),
  status: z.enum(Constants.public.Enums.time_entry_status),
});

export const timeEntryAuditRowSchema = z.object({
  id: uuidSchema,
  entry_id: uuidSchema,
  user_id: uuidSchema.nullable(),
  actor_id: uuidSchema,
  person: auditName,
  actor: auditName,
  action: z.enum(['edit', 'delete']),
  created_at: z.string(),
  before_entry: auditedEntryStateSchema,
  after_entry: auditedEntryStateSchema.nullable(),
});

/** Calendar ids include synthetic ones (canonical segments); only persisted uuids are kept. */
export const calendarEntryIdListSchema = z.array(z.string().max(128)).max(ID_LIST_LIMIT);

export const reviewChangeRequestInputSchema = z.object({
  requestId: uuidSchema,
  action: z.enum(['approve', 'reject']),
});

export const optionalOrganizationIdSchema = uuidSchema.optional();
