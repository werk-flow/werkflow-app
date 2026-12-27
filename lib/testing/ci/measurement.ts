// What a CI job measures about itself (scripts/ci/job.ts): its cost and the runner's measurement
// inputs. lib/testing/ci-cost/summary.ts sums them; no gate reads them.
import { z } from 'zod';
import { type CiResult, type JobCost, positiveIntegerSchema } from './results';

/** Steps inside a job body that set the job up rather than prove a gate: a browser shard's build and server. */
const SETUP_STEPS: readonly string[] = ['step:server'];

/** The cost of `result` so far, or whole once it completed. */
export function jobCost(result: CiResult, machineStart: boolean): JobCost {
  return {
    machineStart,
    setupMs: result.groups
      .filter((group) => SETUP_STEPS.includes(group.id))
      .reduce((sum, group) => sum + group.durationMs, 0),
    wallMs:
      result.completedAt === null
        ? null
        : // A clock set back while the job ran must not make its result unreadable.
          Math.max(0, Date.parse(result.completedAt) - Date.parse(result.startedAt)),
  };
}

/** GitHub's merge-queue branch: `…/gh-readonly-queue/<base>/pr-<n>-<sha>`. */
const QUEUE_REF = /\/pr-(\d+)-[0-9a-f]{40}$/;

/**
 * The pull requests in CI_PRS: numbers separated by commas, or GitHub's merge-queue ref. Empty for
 * an empty value; a value of neither form is unreadable.
 */
export function pullRequestsOf(value: string | undefined): number[] | { unreadable: string } {
  if (!value) return [];
  const queued = QUEUE_REF.exec(value)?.[1];
  const numbers = z
    .array(positiveIntegerSchema)
    .safeParse(queued ? [Number(queued)] : /^\d+(,\d+)*$/.test(value) ? value.split(',').map(Number) : []);
  return numbers.success && numbers.data.length
    ? [...new Set(numbers.data)]
    : { unreadable: `CI_PRS "${value}" is neither PR numbers nor a merge-queue ref` };
}

/** The runner's measurement inputs to a job (scripts/ci/job.ts names them), and a warning for each it could not read. */
export function measurementInputs(environment: Readonly<Record<string, string | undefined>>): {
  prs: number[];
  /** Null when CI_RUN_ATTEMPT cannot be read: unknown, never a first attempt. */
  attempt: number | null;
  warnings: string[];
} {
  const warnings: string[] = [];
  const prs = pullRequestsOf(environment.CI_PRS);
  if ('unreadable' in prs) warnings.push(prs.unreadable);
  const attempt = positiveIntegerSchema.safeParse(Number(environment.CI_RUN_ATTEMPT || '1'));
  if (!attempt.success) warnings.push(`CI_RUN_ATTEMPT "${environment.CI_RUN_ATTEMPT}" is no attempt number`);
  return {
    prs: 'unreadable' in prs ? [] : prs,
    attempt: attempt.success ? attempt.data : null,
    warnings,
  };
}
