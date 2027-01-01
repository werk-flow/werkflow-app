import type { GroupTimingRequirements } from '../selection/test-groups';
import { comparedScreen } from './screen-comparison-run';
import { isVisualReferenceUpdateRun } from './visual-reference-updates';

// "certification" is retired (pre-Wave-3 step 2, 2026-09-14, decision D4 of
// the testing-system review): acceptance is the group lane through test:verify.
// The value stays in the list so historical manifests still parse; the runner
// no longer accepts it.
export const PLAYWRIGHT_LANES = ['group', 'iteration', 'certification', 'diagnostic', 'direct'] as const;
export type PlaywrightLane = (typeof PLAYWRIGHT_LANES)[number];

/** A post-journey baseline failure still needs its browser trace for diagnosis. */
export function retainPerformanceTrace(lane: PlaywrightLane, timing?: GroupTimingRequirements): boolean {
  return (
    lane === 'diagnostic' || Boolean(timing?.requiredScenarios?.length || timing?.requiredLabSteps?.length)
  );
}

export const RUNNABLE_LANES = [
  'group',
  'iteration',
  'diagnostic',
] as const satisfies readonly PlaywrightLane[];

export const PLAYWRIGHT_SUITES = ['golden', 'audit', 'canary'] as const;
export type PlaywrightSuite = (typeof PLAYWRIGHT_SUITES)[number];

// Where a run's authoritative backend lives (docs/decisions/0006-testing-architecture.md):
// golden and audit batteries run against the local Supabase stack by default; the canary
// suite runs only against staging. `--target cloud` on golden/audit is
// the deliberate exception for wave-end and partner-milestone verification
// (decision D11).
export const PLAYWRIGHT_TARGETS = ['local', 'cloud'] as const;
export type PlaywrightTarget = (typeof PLAYWRIGHT_TARGETS)[number];

export function defaultTargetForSuite(suite: PlaywrightSuite): PlaywrightTarget {
  return suite === 'canary' ? 'cloud' : 'local';
}

/**
 * `authoring` is a failure of test code that changed and never passed on its
 * current content: iteration, not a false failure of a proven test.
 * `accepted-change` is a visual reference that an accepted design change made
 * stale. The campaign line counts both apart from `harness`, which then
 * measures failures of proven tests (docs/technical/testing.md, Failures).
 */
export const INCIDENT_CLASSES = [
  'product',
  'harness',
  'environment',
  'transient',
  'authoring',
  'accepted-change',
] as const;
export type IncidentClass = (typeof INCIDENT_CLASSES)[number];

export type RunRequest = {
  lane: PlaywrightLane;
  suite: PlaywrightSuite;
  target: PlaywrightTarget;
  grep: string | null;
  reuseRunKey: string | null;
  /** A fresh-world diagnostic of this failed group run (`freshDiagnosisProblem` in group-recovery.ts). */
  freshForRunKey?: string | null;
  /** The screen a comparison records instead of asserting (screen-comparison-run.ts). */
  comparedScreen?: string | null;
  /** Whether WERKFLOW_UPDATE_VISUAL_REFERENCES asks to rewrite visual references. */
  referenceUpdate?: boolean;
};

export type FocusedIterationAttempt = {
  runKey: string;
  status: 'failed';
  classification: IncidentClass | null;
  classifiedAt: string | null;
};

/** Why a run may not compare a screen; checked before Boat is asked, and again where the run starts. */
export function comparisonProblems(
  request: Pick<RunRequest, 'comparedScreen' | 'referenceUpdate'> & { lane?: string; suite?: string },
): string[] {
  if (!request.comparedScreen) return [];
  if (request.lane !== 'iteration' || request.suite !== 'audit')
    return ['--compare is available only in a focused audit iteration; every other run asserts.'];
  return request.referenceUpdate
    ? ['--compare writes no visual reference; update them in a run of their own.']
    : [];
}

export function validateRunRequest(request: RunRequest): string[] {
  const errors: string[] = [];
  if (request.suite === 'canary' && request.target !== 'cloud') {
    errors.push('The canary suite proves cloud behavior; it only runs with target cloud.');
  }
  if (request.lane === 'iteration' && !request.grep?.trim()) {
    errors.push('Iteration runs require --grep. Complete evidence comes from bun run test:verify.');
  }
  errors.push(...comparisonProblems(request));
  if (request.lane !== 'diagnostic') {
    if (request.reuseRunKey) errors.push('--reuse-run is available only in diagnostic mode.');
    if (request.freshForRunKey) errors.push('--fresh-for is available only in diagnostic mode.');
    return errors;
  }
  if (request.freshForRunKey) {
    // A fresh-world diagnostic repeats the failed run's whole group on a world of its own.
    if (request.grep || request.reuseRunKey)
      errors.push(
        '--fresh-for runs the failed group on a fresh world; it takes neither --grep nor --reuse-run.',
      );
    return errors;
  }
  if (!request.grep?.trim()) errors.push('Diagnostic runs require --grep.');
  if (!request.reuseRunKey)
    errors.push('Diagnostic runs require --reuse-run <run-key>, or --fresh-for <run-key> for a fresh world.');
  return errors;
}

export function validateFocusedSelection(input: {
  lane: PlaywrightLane;
  suite: PlaywrightSuite;
  selectedTestCount: number;
  fullSuiteTestCount: number;
  selectedFiles?: readonly string[];
}): string[] {
  if (input.suite === 'audit' && new Set(input.selectedFiles).size > 1) {
    return [
      'An audit run owns exactly one spec file. Use test:verify --group <id,id> for independent groups.',
    ];
  }
  if (!['iteration', 'diagnostic'].includes(input.lane)) return [];
  if (input.selectedTestCount <= 0) {
    return [`${input.lane === 'iteration' ? 'Iteration' : 'Diagnostic'} selected no tests.`];
  }
  if (input.selectedTestCount >= input.fullSuiteTestCount) {
    const laneName = input.lane === 'iteration' ? 'Iteration' : 'Diagnostic';
    return [`${laneName} must select fewer than all ${input.fullSuiteTestCount} ${input.suite} tests.`];
  }
  return [];
}

export type FocusedIterationRun = {
  runKey: string;
  lane: PlaywrightLane;
  suite: PlaywrightSuite;
  target?: PlaywrightTarget;
  command: string;
  status: string;
  selectedTestIds?: string[];
  classification: IncidentClass | null;
  classifiedAt: string | null;
};

/**
 * The focused iterations of the same tests since their last pass, oldest first. A
 * visual reference update run is no attempt: before 2026-10-03 its writes counted
 * as failed iterations, and two of them blocked the documented update for good. A
 * screen comparison is none either: it passes with drift on the screen.
 */
export function focusedIterationAttemptsSinceLastPass(
  runs: readonly FocusedIterationRun[],
  request: { suite: PlaywrightSuite; target: PlaywrightTarget; selectedTestIds: readonly string[] },
): FocusedIterationAttempt[] {
  const selection = JSON.stringify([...request.selectedTestIds].sort());
  const attempts = runs.filter(
    (run) =>
      run.lane === 'iteration' &&
      !isVisualReferenceUpdateRun(run) &&
      comparedScreen(run) === null &&
      run.suite === request.suite &&
      (run.target ?? 'cloud') === request.target &&
      JSON.stringify([...(run.selectedTestIds ?? [])].sort()) === selection &&
      ['passed', 'failed', 'failed_retained', 'timedout', 'interrupted'].includes(run.status),
  );
  const lastPassedIndex = attempts.findLastIndex((run) => run.status === 'passed');
  return attempts.slice(lastPassedIndex + 1).map((run) => ({
    runKey: run.runKey,
    status: 'failed' as const,
    classification: run.classification,
    classifiedAt: run.classifiedAt,
  }));
}

// Two same-class focused failures in a row end the fresh-world loop: the next
// step is a retained-world diagnostic, never a third attempt. The rerun grant
// that used to override this left with the certification lane.
export function evaluateFocusedIterationRerun(input: { attemptsSinceLastPass: FocusedIterationAttempt[] }): {
  allowed: boolean;
  reason: string | null;
} {
  const latestFailure = input.attemptsSinceLastPass.at(-1);
  if (!latestFailure) return { allowed: true, reason: null };
  if (!latestFailure.classification || !latestFailure.classifiedAt) {
    return {
      allowed: false,
      reason: `Classify failed focused run ${latestFailure.runKey} before another fresh-world iteration.`,
    };
  }

  const previousFailure = input.attemptsSinceLastPass.at(-2);
  const repeatedClass =
    previousFailure?.classification !== null &&
    previousFailure?.classification === latestFailure.classification;
  if (repeatedClass) {
    return {
      allowed: false,
      reason: `The last two focused runs failed in the ${latestFailure.classification} class. Replay the retained world with the diagnostic lane and repair the cause before another fresh-world run.`,
    };
  }
  return { allowed: true, reason: null };
}
