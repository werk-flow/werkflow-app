import {
  fieldSyncBatchSchema,
  fieldSyncEnvelopeSchema,
  TIME_TRANSITION_KIND,
} from '@werkflow/contracts/operations';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { ownClockCountsOnJob } from '@werkflow/domain/own-job-clock';
import { timeTransitionPayloadSchema } from '@werkflow/contracts/time-transition';

// The clock of one session of the stand-in server: it starts clocked out, records what the phone sends
// and answers both of field sync's addresses for it. The rules are the server's in short: an event
// counts once by its id, and only on the version it expects.

const envelopeSchema = fieldSyncEnvelopeSchema.extend({ payload: timeTransitionPayloadSchema });
type Verdict = FieldSyncVerdict & {
  state?: { sessionId: string | null; segmentId: string | null; version: number | null };
};
const CLOSED: Verdict = { outcome: 'rejected', code: 'closed_period' };
const CONFLICT: Verdict = { outcome: 'conflict', code: 'version_conflict' };

const NO_SESSION = {
  sessionId: null,
  sessionVersion: null,
  currentSegmentId: null,
  clockInTime: null,
  statusStartedAt: null,
};
const POLICY = {
  breakMode: 'manual',
  autoBreakThresholdMinutes: 360,
  autoBreakDurationMinutes: 30,
  secondStep: null,
};

export function createStandInClock(titleOf: (jobId: string) => string) {
  let session: {
    sessionId: string;
    sessionVersion: number;
    currentSegmentId: string;
    clockInTime: string;
    statusStartedAt: string;
  } | null = null;
  let activity: TimeActivitySelection | null = null;
  let resume: TimeActivitySelection | null = null;
  /** What ended activities add to today, in minutes. */
  let minutes = 0;
  const answered = new Map<string, Verdict>();

  const jobOf = (selection: TimeActivitySelection | null) =>
    selection?.allocationKind === 'job' && selection.jobId
      ? { id: selection.jobId, title: titleOf(selection.jobId) }
      : null;

  function record(operation: unknown, refuses: boolean): Verdict & { operationId: string } {
    const { operationId, kind, capturedAt, payload } = envelopeSchema.parse(operation);
    if (kind !== TIME_TRANSITION_KIND) throw new Error(`The stand-in records no ${kind}.`);
    const before = answered.get(operationId);
    if (before) return { operationId, ...before, outcome: 'replayed', code: 'replayed' };
    if (refuses) return { operationId, ...CLOSED };
    const { action, expectedSessionId, expectedVersion, selection } = payload;
    if (
      expectedSessionId !== (session?.sessionId ?? null) ||
      expectedVersion !== (session?.sessionVersion ?? null) ||
      (action === 'start') !== (session === null)
    )
      return { operationId, ...CONFLICT };
    const segmentId = crypto.randomUUID();
    const next = {
      sessionId: session?.sessionId ?? crypto.randomUUID(),
      sessionVersion: (session?.sessionVersion ?? 0) + 1,
      currentSegmentId: segmentId,
      clockInTime: session?.clockInTime ?? capturedAt,
      statusStartedAt: capturedAt,
    };
    if (session) minutes += (Date.parse(capturedAt) - Date.parse(session.statusStartedAt)) / 60_000;
    // While no break runs, it is the running activity.
    if (selection?.kind !== 'break') resume = selection;
    activity = selection;
    session = action === 'end' ? null : next;
    const verdict: Verdict = {
      outcome: 'accepted',
      code: 'accepted',
      state: { sessionId: next.sessionId, segmentId, version: next.sessionVersion },
    };
    answered.set(operationId, verdict);
    return { operationId, ...verdict };
  }

  return {
    /** How many events it recorded. */
    recorded: (): number => answered.size,
    /** Whether work runs on a job, which keeps the job from completing. */
    runsOn: (jobId: string): boolean =>
      ownClockCountsOnJob(
        { isClockedIn: session !== null, currentActivity: activity, legacyOpen: false, activeJobId: null },
        jobId,
      ),
    /** The answer to a batch. `refuses` answers a new event as in a closed period. */
    take: (body: unknown, refuses: boolean) => ({
      results: fieldSyncBatchSchema.parse(body).operations.map((operation) => record(operation, refuses)),
    }),
    /** The answer of `GET /api/field-sync/v1/clock`. */
    read: (owner: { userId: string; organizationId: string }) => ({
      ...NO_SESSION,
      ...session,
      ...owner,
      version: String(session?.sessionVersion ?? 0),
      confirmedAt: new Date().toISOString(),
      berlinDate: new Date().toISOString().slice(0, 10),
      status: !session ? 'clocked_out' : activity?.kind === 'break' ? 'on_break' : 'working',
      captureModel: session ? 'canonical' : 'none',
      recoveryReason: null,
      currentActivity: session && activity,
      currentJob: session && jobOf(activity),
      resumeActivity: resume,
      resumeJob: jobOf(resume),
      todayMinutes: minutes,
      workMinutes: 0,
      breakMinutes: 0,
      trackedBreakMinutes: 0,
      standbyMinutes: 0,
      uncountedStandbyMinutes: 0,
      standbyCountsAsWorkingTime: true,
      breakPolicy: POLICY,
      dayBreakPolicy: null,
    }),
  };
}
