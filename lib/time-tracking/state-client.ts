import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { z } from '@/lib/zod';
import { readCauseHeaders } from '@/lib/realtime/read-cause';
import { repeatBrokenRead } from '@/lib/data/repeat-broken-read';
import { timeActivitySelectionSchema } from '@werkflow/contracts/activity-selection-schema';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import type {
  getCurrentClockState as readClock,
  getActiveJobIdsForOrg as readActiveJobs,
} from './clock-state-actions';

const text = z.string();
const nullableText = text.nullable();
const clockJobInfoSchema = z.object({
  id: text,
  title: text,
  jobNumber: nullableText,
  status: text,
  projectName: nullableText,
  clientName: nullableText,
});
// Inline, not imported from ./settings: that module in the layout's client
// bundle grows every route's payload by about 500 bytes (lab counts).
const breakPolicySchema = z.object({
  breakMode: z.enum(['manual', 'automatic']),
  autoBreakThresholdMinutes: z.number(),
  autoBreakDurationMinutes: z.number(),
  // The previous release's server sends none during a deploy: it reads as one step.
  secondStep: z
    .object({ thresholdMinutes: z.number(), durationMinutes: z.number() })
    .nullish()
    .transform((step) => step ?? null),
});

/** The clock state as the server answers it; the phone parses what it kept without signal with it too. */
const clockStateSchema = z
  .object({
    organizationId: text,
    breakPolicy: breakPolicySchema,
    // The previous release's server sends none during a deploy: its day counts by its current rule.
    dayBreakPolicy: breakPolicySchema.nullish().transform((policy) => policy ?? null),
    status: z.enum(['clocked_out', 'working', 'on_break']),
    isClockedIn: z.boolean(),
    isOnBreak: z.boolean(),
    clockInTime: nullableText,
    statusStartedAt: nullableText,
    breakStartTime: nullableText,
    todayMinutes: z.number(),
    workMinutes: z.number(),
    breakMinutes: z.number(),
    // The previous release's server sends none: its break is the tracked one wherever a manual rule reads it.
    trackedBreakMinutes: z.number().optional(),
    timelineSegments: z.array(z.object({ type: z.enum(['work', 'break']), minutes: z.number() })),
    activeJobId: nullableText,
    activeJobInfo: clockJobInfoSchema.nullable(),
    captureModel: z.enum(['canonical', 'legacy', 'none']),
    sessionId: nullableText,
    sessionVersion: z.number().nullable(),
    currentSegmentId: nullableText,
    currentActivity: timeActivitySelectionSchema.nullable(),
    resumeActivity: timeActivitySelectionSchema.nullable(),
    resumeJobInfo: clockJobInfoSchema.nullable(),
    recoveryMeasuredFrom: nullableText.default(null),
    recoveryReason: nullableText,
    legacyOpen: z.boolean(),
    standbyMinutes: z.number(),
    // The previous release's server sends neither: all its standby counts, as it did.
    uncountedStandbyMinutes: z.number().optional(),
    standbyCountsAsWorkingTime: z.boolean().optional(),
    travelMinutes: z.number(),
    calloutMinutes: z.number(),
    internalMinutes: z.number(),
    fetchedAt: text,
  })
  .transform(({ trackedBreakMinutes, uncountedStandbyMinutes, standbyCountsAsWorkingTime, ...state }) => ({
    ...state,
    trackedBreakMinutes: trackedBreakMinutes ?? state.breakMinutes,
    uncountedStandbyMinutes: uncountedStandbyMinutes ?? 0,
    standbyCountsAsWorkingTime: standbyCountsAsWorkingTime ?? true,
  })) satisfies z.ZodType<LiveClockState>;
const failure = z.object({ success: z.literal(false), error: text });
const clockResponse = z.discriminatedUnion('success', [
  failure,
  z.object({ success: z.literal(true), state: clockStateSchema }),
]);
const activeJobsResponse = z.discriminatedUnion('success', [
  failure,
  z.object({ success: z.literal(true), activeJobIds: z.array(text), activeProjectIds: z.array(text) }),
]);

async function readState<Result extends ActionResult>(
  organizationId: string,
  kind: 'clock' | 'active-jobs',
  schema: z.ZodType<Result>,
  signal?: AbortSignal,
): Promise<Result | ActionFailure> {
  try {
    const response = await repeatBrokenRead(
      () =>
        fetch(`/api/time-tracking-state?${new URLSearchParams({ organizationId, kind })}`, {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: readCauseHeaders(signal),
          signal: signal ?? null,
        }),
      signal,
    );
    const parsed = schema.safeParse(await response.json());
    if (!parsed.success || (!response.ok && parsed.data.success))
      return { success: false, error: 'time_state_read_failed' };
    return parsed.data;
  } catch {
    return { success: false, error: 'time_state_read_failed' };
  }
}

/** The browser's read of the clock Server Action's answer, through /api/time-tracking-state. */
export async function fetchCurrentClockState(
  organizationId: string,
  signal?: AbortSignal,
): Promise<Awaited<ReturnType<typeof readClock>>> {
  const result = await readState(organizationId, 'clock', clockResponse, signal);
  if (result.success && result.state.organizationId !== organizationId)
    return { success: false, error: 'organization_changed' };
  return result;
}

/** The browser's read of the active-jobs Server Action's answer, through /api/time-tracking-state. */
export async function fetchActiveJobIdsForOrg(
  organizationId: string,
  signal?: AbortSignal,
): Promise<Awaited<ReturnType<typeof readActiveJobs>>> {
  return readState(organizationId, 'active-jobs', activeJobsResponse, signal);
}
