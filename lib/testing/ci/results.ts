// The one result each CI job writes (scripts/ci/job.ts). `Check` reads the results of its run, and the
// measurements read the `ci-result-*` artifacts GitHub keeps of them.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { CI_EVENTS, CI_JOBS, type CiJob } from './dag';

const shardSchema = z.object({ shard: z.number().int().positive(), groups: z.string().min(1) });
export type CiShard = z.infer<typeof shardSchema>;

/** What the plan decided for the run; only the plan's own result carries it. */
const runPlanSchema = z.object({
  /** The jobs this run executes. */
  jobs: z.array(z.enum(CI_JOBS)),
  /** Why each other job does not run. `Check` passes a skipped job only with its reason here. */
  skips: z.partialRecord(z.enum(CI_JOBS), z.string().min(1)),
  /** The browser shards this run executes. */
  shards: z.array(shardSchema),
  /** The planner's outputs, `$GITHUB_OUTPUT` keys of scripts/ci-plan.ts with the run's changes. */
  outputs: z.record(z.string(), z.string()),
});
export type RunPlan = z.infer<typeof runPlanSchema>;

/** A PR number or an attempt: a positive safe integer, so a measurement input that passes it parses as a receipt. */
export const positiveIntegerSchema = z.number().int().positive();

/**
 * The Plan a job ran under (`planIdentityOf` in lib/testing/ci/check.ts): its run, attempt, start,
 * base and a digest of its decision. A replanned attempt has another identity, a rerun of failed
 * jobs under the same Plan the same one.
 */
const planIdentitySchema = z.object({
  runUrl: z.string().min(1).nullable(),
  attempt: positiveIntegerSchema.nullable(),
  startedAt: z.string().datetime(),
  base: z.string().nullable(),
  /** SHA-256 of the Plan's decision (`plan`), keys sorted. */
  digest: z.string().regex(/^[0-9a-f]{64}$/),
});
export type PlanIdentity = z.infer<typeof planIdentitySchema>;

/** What a job cost (lib/testing/ci/measurement.ts). */
const jobCostSchema = z.object({
  /** One per job process on a CI runner; none on a workstation. */
  machineStart: z.boolean(),
  /** A browser shard's build and server start. */
  setupMs: z.number().nonnegative(),
  /** From the job body's start to its result; null while it runs. */
  wallMs: z.number().nonnegative().nullable(),
});
export type JobCost = z.infer<typeof jobCostSchema>;

const ciResultSchema = z.object({
  version: z.literal(1),
  job: z.enum(CI_JOBS),
  /** A browser or component shard's number, otherwise null. */
  shard: z.number().int().positive().nullable(),
  event: z.enum(CI_EVENTS),
  tree: z.string().regex(/^[0-9a-f]{40}$/),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  base: z.string().nullable(),
  /** `running` until the job ends; a result that stays `running` is incomplete. */
  status: z.enum(['running', 'passed', 'failed']),
  groups: z.array(
    z.object({
      id: z.string().min(1),
      outcome: z.enum(['passed', 'failed', 'blocked', 'not-run']),
      durationMs: z.number().nonnegative(),
    }),
  ),
  /** The plan's reason: a full run's, or the selection by diff. */
  planReason: z.string(),
  /** The run whose result stands for this one, when the plan reused a passed tree. */
  reusedFrom: z.string().nullable(),
  /** The owner's `approved: list growth` (docs/technical/testing.md, "Grow a shrink-only list"). */
  listGrowthApproved: z.boolean(),
  /** The CI runner that produced the result, or null on a workstation, whose results never count. */
  producer: z.string().min(1).nullable(),
  /** The run's identity (CI_RUN_URL); a receipt that names no run is invalid. */
  runUrl: z.string().min(1).nullable(),
  startedAt: z.string().datetime(),
  completedAt: z.string().datetime().nullable(),
  plan: runPlanSchema.optional(),
  /**
   * Every job's but Plan's and Check's: the Plan it ran under. Check passes a planned job only by a
   * result that names the run's current Plan, so an attempt that planned again never stands on an
   * earlier Plan's result. Absent on older results, which never pass Check.
   */
  planIdentity: planIdentitySchema.optional(),
  // Measurement (lib/testing/ci/measurement.ts, summed by scripts/ci-cost.ts). Optional: results written before it hold none, and no gate
  // reads them.
  /** The pull requests the run serves: a PR run's one, a queue run's last one; none for a push or a full run. */
  prs: z.array(positiveIntegerSchema).optional(),
  /** The run's attempt, 1 for the first; a rerun of its failed jobs counts up (CI_RUN_ATTEMPT). Null: unreadable. */
  attempt: positiveIntegerSchema.nullable().optional(),
  cost: jobCostSchema.optional(),
});
export type CiResult = z.infer<typeof ciResultSchema>;

/** The file a job writes in the results directory: `<job>.json`, a shard's `<job>-<n>.json`. */
export function resultFileName(job: CiJob, shard: number | null): string {
  return shard === null ? `${job}.json` : `${job}-${shard}.json`;
}

function parseFile<Result>(path: string, schema: z.ZodType<Result>): Result | { unreadable: string } {
  if (!existsSync(path)) return { unreadable: `${path} is missing` };
  try {
    const parsed = schema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    return parsed.success
      ? parsed.data
      : { unreadable: `${path} is no valid result: ${parsed.error.message}` };
  } catch (error) {
    return {
      unreadable: `${path} cannot be read: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** The result in `path`, or why it cannot count. */
export const readResult = (path: string): CiResult | { unreadable: string } =>
  parseFile(path, ciResultSchema);

// Only measurements accept retired jobs in the artifacts GitHub still keeps.
const RETIRED_JOBS = ['midnight', 'ios'] as const;
const keptJobSchema = z.enum([...CI_JOBS, ...RETIRED_JOBS]);
const keptResultSchema = ciResultSchema.extend({
  job: keptJobSchema,
  plan: runPlanSchema
    .extend({ jobs: z.array(keptJobSchema), skips: z.partialRecord(keptJobSchema, z.string().min(1)) })
    .optional(),
});

// Drop retired jobs from plans and omit their own results, including any groups they recorded.
function withoutRetiredJobs({ job, plan, ...result }: z.infer<typeof keptResultSchema>): CiResult[] {
  const current = (name: string): name is CiJob => CI_JOBS.some((active) => active === name);
  if (!current(job)) return [];
  if (!plan) return [{ ...result, job }];
  const skips = { ...plan.skips };
  for (const retired of RETIRED_JOBS) delete skips[retired];
  const jobs = plan.jobs.filter(current);
  return [{ ...result, job, plan: { ...plan, jobs, skips } }];
}

/**
 * Every result under `folder`, at any depth, oldest first: the `ci-result-*` artifacts of one or more
 * runs, as `gh run download <run id> -p 'ci-result-*'` leaves them. An unreadable file throws.
 */
export function readResults(folder: string): CiResult[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.json'))
    .flatMap((file) => {
      const result = parseFile(join(folder, file), keptResultSchema);
      if ('unreadable' in result) throw new Error(result.unreadable);
      return withoutRetiredJobs(result);
    })
    .toSorted((left, right) => left.startedAt.localeCompare(right.startedAt));
}
