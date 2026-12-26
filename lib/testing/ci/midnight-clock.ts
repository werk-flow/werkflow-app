import { clockPastMidnight, nextMidnightWindowOpens } from '../runner/group-schedule';

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * Whether this run is a proof of the moved clock: ci.yml started by hand, whose shards all act as if
 * they started inside the midnight start window. Throws on a branch that ships.
 */
export function isMidnightProof(environment: Environment): boolean {
  if (environment.CI_MIDNIGHT_PROOF !== 'true') return false;
  const branch = environment.GITHUB_REF_NAME;
  if (branch === 'main' || branch === 'production')
    throw new Error(`A midnight proof run never runs on ${branch}.`);
  return true;
}

/**
 * The clock a browser shard that starts at `now` moves its runner to, or undefined to keep the real
 * one. Only a GitHub-hosted runner, one disposable machine per job, moves its clock; any other
 * runner starts the shard after the window instead (startDeferral in run-commit.ts).
 */
export function shardClock(environment: Environment, now: Date): Date | undefined {
  const start = isMidnightProof(environment) ? nextMidnightWindowOpens(now) : now;
  return environment.RUNNER_ENVIRONMENT === 'github-hosted' ? clockPastMidnight(start) : undefined;
}

/**
 * Runs a shard's work on the clock `shardClock` names, and puts the real clock back however the work
 * ends: the result the caller writes next and the uploads after it carry real times. A clock that
 * did not move, or left its shift, fails the shard. `shiftClock` is .github/scripts/shift-clock.sh.
 */
export async function onShardClock(
  clock: Date | undefined,
  shiftClock: (...args: ['set', string] | ['restore']) => Promise<boolean>,
  work: () => Promise<boolean>,
): Promise<boolean> {
  if (!clock) return work();
  let passed = false;
  let restored = false;
  try {
    passed = (await shiftClock('set', clock.toISOString())) && (await work());
  } finally {
    restored = await shiftClock('restore');
  }
  return passed && restored;
}
