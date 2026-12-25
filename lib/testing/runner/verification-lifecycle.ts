import type { GroupResult } from '../evidence/group-evidence';
import { PREPARED_PLAN_ENV } from './prepared-plan';

type VerificationReportState = {
  status: 'running' | 'passed' | 'failed';
  completedAt: string | null;
  results: GroupResult[];
};

/** The groups a report plans, as a result needs them; verify.ts keeps them beside the report. */
export const PLANNED_GROUPS_FILE = 'planned-groups.json';
type PlannedGroup = Pick<GroupResult, 'groupId' | 'fingerprint' | 'logPath'>;

/** A blocked result, dated `at`, for each planned group that `results` does not hold. */
export function blockedResults(
  planned: readonly PlannedGroup[],
  results: readonly Pick<GroupResult, 'groupId'>[],
  at: string,
  reason: string,
): GroupResult[] {
  const finished = new Set(results.map((result) => result.groupId));
  return planned
    .filter((group) => !finished.has(group.groupId))
    .map((group) => ({
      ...group,
      status: 'blocked',
      startedAt: at,
      completedAt: at,
      durationMs: 0,
      runKey: null,
      buildId: null,
      reason,
    }));
}

/** Own the report from first publication through setup, execution and terminal accounting. */
export async function withVerificationReport(input: {
  report: VerificationReportState;
  groups: readonly PlannedGroup[];
  publish: () => void;
  run: (signal: AbortSignal) => Promise<void>;
  summarize: () => void;
  /** Prunes the run archive after the report and its summary, and returns the line to log. */
  prune: () => string;
}): Promise<void> {
  const { report } = input;
  const controller = new AbortController();
  const stop = (): void =>
    controller.abort(new Error('Verification interrupted; unfinished groups remain unproven.'));
  const previousPreparedPlan = process.env[PREPARED_PLAN_ENV];
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  let unfinishedReason = 'Verification ended before this group produced a result.';
  let verificationFailed = false;
  try {
    input.publish();
    await input.run(controller.signal);
    controller.signal.throwIfAborted();
  } catch (error) {
    verificationFailed = true;
    report.status = 'failed';
    unfinishedReason = `Verification stopped before a group result: ${error instanceof Error ? error.message : String(error)}`;
    throw error;
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    if (previousPreparedPlan === undefined) delete process.env[PREPARED_PLAN_ENV];
    else process.env[PREPARED_PLAN_ENV] = previousPreparedPlan;
    report.completedAt = new Date().toISOString();
    report.results.push(
      ...blockedResults(input.groups, report.results, report.completedAt, unfinishedReason),
    );
    if (report.status === 'running' || report.results.some((result) => result.status !== 'passed'))
      report.status = 'failed';
    try {
      finalize([input.publish, input.summarize], verificationFailed);
    } finally {
      pruneAfterReport(input.prune);
    }
  }
}

/** Every run ends with retention; a pruning failure is logged and never changes the run's result. */
function pruneAfterReport(prune: () => string): void {
  try {
    console.info(`[verify] ${prune()}`);
  } catch (error) {
    // -- Archive pruning follows publication and cannot change the recorded verification result.
    console.error(
      `[verify] Pruning the run archive failed; the report stands: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Attempts every finalization step. A step failure surfaces only when the
 * verification itself succeeded; otherwise it is reported as secondary so the
 * original verification error stays the one the caller receives.
 */
function finalize(steps: readonly (() => void)[], verificationFailed: boolean): void {
  const failures: unknown[] = [];
  for (const step of steps) {
    try {
      step();
    } catch (error) {
      failures.push(error);
    }
  }
  const [first, ...rest] = failures;
  if (!failures.length) return;
  for (const failure of verificationFailed ? failures : rest)
    console.error(
      `[verify] Report finalization also failed: ${failure instanceof Error ? failure.message : String(failure)}`,
    );
  if (!verificationFailed) throw first;
}
