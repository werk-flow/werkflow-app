import { setTimeout as sleep } from 'node:timers/promises';
import { resolveBusinessDate } from './business-date';
import { withStackLock, type StackLockMode } from './stack-lock';

/**
 * No browser group starts from 23:40 to 00:10 Berlin time. A group snapshots
 * its business date when it starts, so a group that crosses midnight checks the
 * old day against an application that already shows the new one. The lead
 * covers the longest recorded group (`audit:wave-1:a1`: median about 8, maximum
 * 13.6 minutes in the reports up to October 2026) with headroom. The trail is
 * A3-R02's precondition of ten completed Berlin minutes after midnight.
 */
export const MIDNIGHT_START_WINDOW = { leadMs: 20 * 60_000, trailMs: 10 * 60_000 } as const;

/** `timeout-minutes` of the `browser` job in .github/workflows/ci.yml; a test keeps the two equal. */
export const CI_BROWSER_JOB_TIMEOUT_MS = 45 * 60_000;

/**
 * How long a job's process group may still run after its timeout: SIGTERM, then SIGKILL this much
 * later (scripts/ci/process-executor.ts).
 */
export const CI_JOB_STOP_GRACE_MS = 10_000;

/**
 * `timeout-minutes` of the `fast` job in .github/workflows/ci.yml, which every browser shard needs
 * before it starts (lib/testing/ci/dag.ts); a test keeps the two equal.
 */
export const CI_FAST_JOB_TIMEOUT_MS = 30 * 60_000;

/**
 * The lead of a CI hold: a Browser job that the plan lets start now starts at the latest when Fast
 * times out, and ends, at the latest, as the window opens.
 */
const CI_HOLD_LEAD_MS = MIDNIGHT_START_WINDOW.leadMs + CI_FAST_JOB_TIMEOUT_MS + CI_BROWSER_JOB_TIMEOUT_MS;

/** The longest CI hold; the `midnight` job's own timeout in ci.yml covers it. */
export const CI_MIDNIGHT_HOLD_MAX_MS = CI_HOLD_LEAD_MS + MIDNIGHT_START_WINDOW.trailMs;

const HOUR_MS = 3_600_000;

/** Berlin is UTC+1 or UTC+2 and changes offset at 02:00 or 03:00 local time, never at midnight. */
function berlinMidnight(date: string): number {
  const utcMidnight = Date.parse(`${date}T00:00:00Z`);
  const summerMidnight = utcMidnight - 2 * HOUR_MS;
  return resolveBusinessDate(undefined, new Date(summerMidnight)) === date
    ? summerMidnight
    : utcMidnight - HOUR_MS;
}

/** Milliseconds from `now` until the window closes, when `now` is at most `leadMs` before Berlin midnight or inside the trail. */
function waitUntilWindowCloses(now: Date, leadMs: number): number {
  const time = now.getTime();
  const midnight = berlinMidnight(resolveBusinessDate(undefined, new Date(time + leadMs)));
  const closesAt = midnight + MIDNIGHT_START_WINDOW.trailMs;
  return time >= midnight - leadMs && time < closesAt ? closesAt - time : 0;
}

/** Milliseconds until a browser group may start: zero outside the midnight window, never more than the window. */
export function midnightStartWaitMs(now: Date): number {
  return waitUntilWindowCloses(now, MIDNIGHT_START_WINDOW.leadMs);
}

/**
 * When a CI run's browser shards may start, or undefined to start them now. CI's `Plan` asks this,
 * and the wait runs in the `midnight` job, so a Browser job's timeout measures browser work only.
 * The hold opens one Fast and one Browser timeout before the window: a shard that the plan let
 * start earlier cannot reach a group inside it, because Fast and the shard end first.
 */
export function ciBrowserHoldUntil(now: Date): Date | undefined {
  const waitMs = waitUntilWindowCloses(now, CI_HOLD_LEAD_MS);
  return waitMs ? new Date(now.getTime() + waitMs) : undefined;
}

/**
 * Milliseconds until a CI Browser job whose timeout starts now may start: zero when it ends by its
 * timeout and the stop's grace before the window opens, else the wait until the window closes.
 * Plan's hold covers shards that start as soon as Fast passes; a runner that starts them one after
 * another asks this before each start, and its executor asks again once the job's timeout starts,
 * after a slot or the stack (startDeferral in lib/testing/ci/run-commit.ts), so a late shard waits
 * instead of blocking its groups.
 */
export function ciBrowserStartWaitMs(now: Date): number {
  return waitUntilWindowCloses(
    now,
    MIDNIGHT_START_WINDOW.leadMs + CI_BROWSER_JOB_TIMEOUT_MS + CI_JOB_STOP_GRACE_MS,
  );
}

/** The hold of a CI proof run (`midnight_proof_minutes` in ci.yml), which pretends the window is open. Never on a branch that ships. */
export function midnightProofHoldUntil(input: { now: Date; minutes: string; ref: string }): Date {
  if (input.ref === 'main' || input.ref === 'production')
    throw new Error(`A midnight proof run never runs on ${input.ref}.`);
  const minutes = Number(input.minutes);
  const longest = CI_MIDNIGHT_HOLD_MAX_MS / 60_000;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > longest)
    throw new Error(`A midnight proof holds 1 to ${longest} minutes.`);
  return new Date(input.now.getTime() + minutes * 60_000);
}

/**
 * Holds a browser group until the midnight window closes; the signal cancels the wait. A CI job's
 * timeout counts the wait as work, so in CI the group is blocked at once instead: the shard ends
 * with a classified result, never a cancellation. `ciBrowserHoldUntil` and `ciBrowserStartWaitMs`
 * keep a run's shards out of the window; this block is left for a shard that started late, after a
 * GitHub runner queue or a manual rerun.
 * Returns the block reason or the command result.
 */
export async function holdOutsideMidnightWindow<T extends object | void>(input: {
  groupId: string;
  ci: boolean;
  signal: AbortSignal;
  log: (line: string) => void;
  now?: () => Date;
  localStack: { mode: StackLockMode; support: boolean; repositoryRoot: string } | undefined;
  launch: (holdEnvironment: Readonly<Record<string, string>>) => Promise<T>;
}): Promise<string | T> {
  // A different worktree can hold the stack past 23:40 Berlin.
  const execute = async (holdEnvironment: Readonly<Record<string, string>>) => {
    const now = input.now?.() ?? new Date();
    const waitMs = midnightStartWaitMs(now);
    if (waitMs) {
      const window =
        "Berlin time is inside the midnight start window (23:40 to 00:10), where a group's business date can change or its day is too young";
      const until = `${new Date(now.getTime() + waitMs).toISOString()} (00:10 Berlin)`;
      if (input.ci)
        return `harness, midnight start window: ${window}. A CI job's timeout would count the ${Math.ceil(waitMs / 60_000)} min wait, so the group did not run; rerun the failed job after ${until}.`;
      input.log(`${input.groupId}: ${window}; waiting ${Math.ceil(waitMs / 60_000)} min until ${until}.`);
      await sleep(waitMs, undefined, { signal: input.signal });
    }
    return input.launch(holdEnvironment);
  };
  return input.localStack
    ? withStackLock({ ...input.localStack, operation: input.groupId, signal: input.signal }, execute)
    : execute({});
}

/**
 * Changed-spec-first (docs/technical/testing.md, How selection works): in a
 * change plan the browser groups whose own test code changed form the first
 * tier. When one of them fails, the groups of the later tier are blocked for
 * this attempt only, so a wrong new or rewritten spec costs its own run and
 * not the whole plan. The blocked groups run in the repair plan.
 */
export function changedTestsFirstBlock(failedFirstTierGroupIds: readonly string[]): string | undefined {
  if (!failedFirstTierGroupIds.length) return undefined;
  return `Changed-spec tier failed (${[...failedFirstTierGroupIds].sort().join(', ')}); the groups selected only by product scope wait for its repair.`;
}

/**
 * Whether a group shares the schedule's workers with its neighbours. The static gates and the unit
 * suite only read the checkout, so they overlap one another: CI's fast job runs them in one
 * `--jobs` run (scripts/ci/job.ts). The component contracts need no server, account or test world,
 * and four at once on a Boat machine kept their slowest test under half its timeout. A browser
 * group overlaps unless its timing needs the machine alone. A SQL group runs alone.
 */
export function overlapsNeighbours(kind: string, exclusive: boolean): boolean {
  return ['static', 'unit', 'ui'].includes(kind) || (['audit', 'golden'].includes(kind) && !exclusive);
}

/** One shared batch per tier, then its exclusive groups. One worker keeps plan order. */
export async function runGroupSchedule<T>(input: {
  entries: readonly T[];
  jobs: number;
  canOverlap: (entry: T) => boolean;
  run: (entry: T) => Promise<void>;
  tier?: (entry: T) => number;
  seconds?: (entry: T) => number;
  sharedFixtures?: (entry: T) => readonly string[];
}): Promise<void> {
  const jobs = Math.max(1, Math.floor(input.jobs));
  if (jobs === 1) {
    for (const entry of input.entries) await input.run(entry);
    return;
  }
  for (const tier of Map.groupBy(input.entries, input.tier ?? (() => 0)).values()) {
    const { shared = [], exclusive = [] } = Object.groupBy(tier, (entry) =>
      input.canOverlap(entry) ? 'shared' : 'exclusive',
    );
    const queue = shared.map((entry) => ({
      entry,
      seconds: input.seconds?.(entry) ?? 0,
      fixtures: input.sharedFixtures?.(entry) ?? [],
    }));
    queue.sort((left, right) => right.seconds - left.seconds);
    const busy = new Set<string>();
    let stopped = false;
    // One release can unblock several independent groups. Wake every idle worker
    // to claim the longest eligible group before yielding again.
    let waiting: PromiseWithResolvers<void> | undefined;
    const workers = Array.from({ length: Math.min(jobs, queue.length) }, async () => {
      while (!stopped && queue.length) {
        const index = queue.findIndex((group) => group.fixtures.every((fixture) => !busy.has(fixture)));
        if (index < 0) {
          waiting ??= Promise.withResolvers<void>();
          await waiting.promise;
          continue;
        }
        const [next] = queue.splice(index, 1);
        if (!next) return;
        for (const fixture of next.fixtures) busy.add(fixture);
        try {
          await input.run(next.entry);
        } catch (error) {
          stopped = true;
          throw error;
        } finally {
          for (const fixture of next.fixtures) busy.delete(fixture);
          waiting?.resolve();
          waiting = undefined;
        }
      }
    });
    const outcomes = await Promise.allSettled(workers);
    const failure = outcomes.find((outcome) => outcome.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
    for (const entry of exclusive) await input.run(entry);
  }
}
