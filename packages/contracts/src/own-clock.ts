import { timeActivitySelectionSchema } from './activity-selection-schema';
import { uuidSchema } from './uuid';
import { z } from './zod';

// `GET /api/field-sync/v1/clock` (decision record 0010): the caller's own clock
// in the chosen organization, as the web's clock reads it. The fields keep the
// names and meanings of `LiveClockState` (`@werkflow/domain/clock-state`), so a
// native client runs the shared clock rules on them. A field leaves or changes
// meaning only in `/v2/`.

const instantSchema = z.iso.datetime({ offset: true });

/** A job as the clock names it. */
const clockJobSchema = z.strictObject({ id: uuidSchema, title: z.string() });

/** One version of the organization's break rule. */
const breakPolicySchema = z.strictObject({
  breakMode: z.enum(['manual', 'automatic']),
  autoBreakThresholdMinutes: z.number(),
  autoBreakDurationMinutes: z.number(),
  secondStep: z.strictObject({ thresholdMinutes: z.number(), durationMinutes: z.number() }).nullable(),
});

export const ownClockSchema = z.strictObject({
  /** The content version, also the `ETag`; `confirmedAt` is outside it. */
  version: z.string(),
  /** When the server computed this clock and its minutes. */
  confirmedAt: instantSchema,
  /** The Berlin day the minutes belong to; the next day answers a new version. */
  berlinDate: z.iso.date(),
  userId: uuidSchema,
  organizationId: uuidSchema,
  status: z.enum(['clocked_out', 'working', 'on_break']),
  /** What runs: a live session, time of the clock from before live capture, or nothing. */
  captureModel: z.enum(['canonical', 'legacy', 'none']),
  /** The open session, its version and its running segment, as a `time.transition` names them. */
  sessionId: uuidSchema.nullable(),
  sessionVersion: z.number().int().nullable(),
  currentSegmentId: uuidSchema.nullable(),
  /** The open session's recorded start for recovery. If absent, use clockInTime. */
  recoveryMeasuredFrom: instantSchema.exactOptional(),
  /** Why the open session ends only through recovery; any value but null means it does. */
  recoveryReason: z.string().nullable(),
  /**
   * Since when the time has run without a gap, for display. Approved corrections count on a `canonical` clock
   * only; a shift from before the previous Berlin day keeps its recorded start (decision 0010, amendment
   * 2026-12-26 on the clock's start).
   */
  clockInTime: instantSchema.nullable(),
  /** Since when the running activity counts. An approved correction of its start moves it on a `canonical` clock only. */
  statusStartedAt: instantSchema.nullable(),
  currentActivity: timeActivitySelectionSchema.nullable(),
  currentJob: clockJobSchema.nullable(),
  /** What the next step goes on with: the interrupted activity in a break, else the current one. Without its job when the person may not clock on it. */
  resumeActivity: timeActivitySelectionSchema.nullable(),
  resumeJob: clockJobSchema.nullable(),
  /**
   * Today's closed minutes. The running activity is not in them: it counts from
   * `statusStartedAt`, or from the Berlin midnight when it began before today.
   */
  todayMinutes: z.number(),
  workMinutes: z.number(),
  breakMinutes: z.number(),
  /** Inputs of the break rule beside `todayMinutes`. */
  trackedBreakMinutes: z.number(),
  standbyMinutes: z.number(),
  uncountedStandbyMinutes: z.number(),
  standbyCountsAsWorkingTime: z.boolean(),
  /** The current break rule; a running day counts by it. */
  breakPolicy: breakPolicySchema,
  /** The rule a day that has ended counts by; null while the clock runs. */
  dayBreakPolicy: breakPolicySchema.nullable(),
});
export type OwnClock = z.infer<typeof ownClockSchema>;
