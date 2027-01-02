import { uuidSchema } from './uuid';
import { z } from './zod';

// `GET /api/field-sync/v1/time?from=&to=` (decision record 0010): the caller's own
// time entries of a Berlin date range and their own Zeitkonto, as the
// employee's Verlauf and Zeitkonto pages show them. It is the one shape the
// server sends; a native client reads the same JSON. A field leaves or
// changes meaning only in `/v2/`.

/** The most Berlin days one read covers, both ends included: two whole months and more. */
const OWN_TIME_MAX_RANGE_DAYS = 62;

const DAY_MS = 86_400_000;
const localDateSchema = z.iso.date();
const nullableText = z.string().nullable();

/** The query of one read: two Berlin dates in order, at most `OWN_TIME_MAX_RANGE_DAYS` days. */
export const ownTimeRangeSchema = z
  .strictObject({ from: localDateSchema, to: localDateSchema })
  .refine(({ from, to }) => {
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS + 1;
    return days >= 1 && days <= OWN_TIME_MAX_RANGE_DAYS;
  });
export type OwnTimeRange = z.infer<typeof ownTimeRangeSchema>;

/**
 * One recorded entry as the Verlauf pairs it into activities. `status` is its
 * approval state; `pendingCorrection` names the open `Zeitkorrektur` that
 * would change it. An entry on a day of a closed period is no longer editable.
 */
const ownTimeEntrySchema = z.strictObject({
  id: z.string(),
  entryType: z.string(),
  activityKind: nullableText,
  timestamp: z.string(),
  jobId: nullableText,
  status: z.string(),
  isManual: z.boolean(),
  pendingCorrection: z
    .strictObject({
      requestId: z.string(),
      kind: z.string(),
      /** The office asked a question about this or another open request for the entry, which the caller answers. */
      awaitsAnswer: z.boolean(),
    })
    .nullable(),
  inClosedPeriod: z.boolean(),
  /**
   * The source a `time.correction_request` of this entry names, as its
   * payload's `source` takes it. `version` is opaque: sent back with the
   * source, it files the request only while the source is unchanged, and
   * answers `conflict` `version_conflict` once the office changed it.
   * Entries of one source share it. Null when the entry names no source.
   */
  correctionSource: z
    .strictObject({
      kind: z.string(),
      id: z.string(),
      factId: z.string().optional(),
      version: z.string(),
    })
    .nullable(),
});

/** A month's result for the caller; one the preparation could not calculate names its causes. */
const periodOutcomeSchema = z.discriminatedUnion('computed', [
  z.strictObject({
    computed: z.literal(true),
    targetMinutes: z.number().int(),
    creditedMinutes: z.number().int(),
    periodDeltaMinutes: z.number().int(),
    closingBalanceMinutes: z.number().int(),
  }),
  z.strictObject({ computed: z.literal(false), causes: z.array(z.string()) }),
]);

/** The caller's own Zeitkonto: the account, the newest months and the newest account events. */
const ownTimeAccountSchema = z.strictObject({
  account: z.strictObject({ currentBalanceMinutes: z.number().int(), openedOn: localDateSchema }).nullable(),
  periods: z.array(
    z.strictObject({
      id: z.string(),
      startDate: localDateSchema,
      endDate: localDateSchema,
      state: z.string(),
      outcome: periodOutcomeSchema,
    }),
  ),
  /** The caller has calculated months older than `periods`, the newest 24; they are inside the balance. */
  hasMorePeriods: z.boolean(),
  events: z.array(
    z.strictObject({
      id: z.string(),
      kind: z.string(),
      effectiveDate: localDateSchema,
      minutes: z.number().int(),
      reason: z.string(),
    }),
  ),
  /** Older account events exist; they are inside the balance. */
  hasMoreEvents: z.boolean(),
});

/**
 * A job an entry of the range names, as the employee's Verlauf names it: its
 * number, and its title, empty when it has none.
 */
const ownTimeJobSchema = z.strictObject({ id: uuidSchema, jobNumber: nullableText, title: z.string() });

export const ownTimeSchema = z.strictObject({
  /** The content version, also the `ETag`; the read time is outside it. */
  version: z.string(),
  confirmedAt: z.iso.datetime({ offset: true }),
  userId: uuidSchema,
  organizationId: uuidSchema,
  /**
   * The caller's own employee record in the organization, which every
   * `time.correction_request` names. Null for a member without one.
   */
  employeeRecordId: uuidSchema.nullable(),
  from: localDateSchema,
  to: localDateSchema,
  entries: z.array(ownTimeEntrySchema),
  /**
   * The jobs `entries` name, once each. An entry's job that the Verlauf does
   * not name either is missing here.
   */
  jobs: z.array(ownTimeJobSchema),
  timeAccount: ownTimeAccountSchema,
});
export type OwnTime = z.infer<typeof ownTimeSchema>;
