import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';

// The clock of one person as the server answers it and a phone carries it on without signal. Types only.

/** One step of the automatic break: from this much presence, this much break in total. */
export type BreakStep = { thresholdMinutes: number; durationMinutes: number };

/** One version of the break rule: the mode, its first automatic step and the optional second one. */
export type BreakPolicyValues = {
  breakMode: 'manual' | 'automatic';
  autoBreakThresholdMinutes: number;
  autoBreakDurationMinutes: number;
  secondStep: BreakStep | null;
};

export type ClockStatus = 'clocked_out' | 'working' | 'on_break';

export type ClockJobInfo = {
  id: string;
  title: string;
  jobNumber: string | null;
  status: string;
  projectName: string | null;
  clientName: string | null;
};

export type ClockTimelineSegment = {
  type: 'work' | 'break';
  minutes: number;
};

export type LiveClockState = {
  organizationId: string;
  /** The organization's current rule: the clock's controls and a running day count by it. */
  breakPolicy: BreakPolicyValues;
  /**
   * The rule today's closed day counts by while nothing runs: the version in
   * force at its last entry (`dayBreakPolicy`). Null while the clock runs,
   * and after any clock action, whose day counts by the current rule.
   */
  dayBreakPolicy: BreakPolicyValues | null;
  status: ClockStatus;
  isClockedIn: boolean;
  isOnBreak: boolean;
  clockInTime: string | null;
  statusStartedAt: string | null;
  breakStartTime: string | null;
  todayMinutes: number;
  /** Today's work and break, split by the rule the day counts by. */
  workMinutes: number;
  breakMinutes: number;
  /** Today's closed tracked break before any rule: what a manual rule deducts. */
  trackedBreakMinutes: number;
  timelineSegments: ClockTimelineSegment[];
  activeJobId: string | null;
  activeJobInfo: ClockJobInfo | null;
  captureModel: 'canonical' | 'legacy' | 'none';
  sessionId: string | null;
  sessionVersion: number | null;
  currentSegmentId: string | null;
  currentActivity: TimeActivitySelection | null;
  /**
   * The activity the next action goes on with: the running one, or on a break
   * the last one before it, so resuming its job takes no question. It has no
   * job when the person may not clock on it (`readClockJobs`). Null when the
   * session has no such activity yet or nothing is running.
   */
  resumeActivity: TimeActivitySelection | null;
  /** The job the running break interrupted, once `resumeActivity` no longer names it. Only the phone app reads it (paused-job.ts). */
  pausedJobId?: string;
  /** Job context of `resumeActivity`. */
  resumeJobInfo: ClockJobInfo | null;
  /** The recorded start for recovery, only when it differs from clockInTime. */
  recoveryMeasuredFrom?: string;
  recoveryReason: string | null;
  legacyOpen: boolean;
  standbyMinutes: number;
  /** Today's closed standby that is no working time (`standby-rule.ts`); part of `standbyMinutes`. */
  uncountedStandbyMinutes: number;
  /** Whether today's standby rule counts standby without a call-out, for the running activity. */
  standbyCountsAsWorkingTime: boolean;
  travelMinutes: number;
  calloutMinutes: number;
  internalMinutes: number;
  fetchedAt: string;
};
