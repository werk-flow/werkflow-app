// A GitHub-hosted shard near midnight runs on a later clock and always gives the real one back; no
// other machine's clock moves (lib/testing/ci/midnight-clock.ts). The hours are proven in
// lib/testing/runner/group-schedule.test.ts, the job body in job.test.ts.
import { expect, test } from 'bun:test';
import { isMidnightProof, onShardClock, shardClock } from './midnight-clock';

const HOSTED = { RUNNER_ENVIRONMENT: 'github-hosted' };
const NOON = new Date('2026-11-24T11:00:00Z');
const NEAR_MIDNIGHT = new Date('2026-11-24T22:30:00Z');
const NEXT_MIDDAY = '2026-11-25T11:00:00.000Z';

test('only a GitHub-hosted runner moves its clock, and only near midnight or in a proof run', () => {
  expect(shardClock(HOSTED, NEAR_MIDNIGHT)?.toISOString()).toBe(NEXT_MIDDAY);
  expect(shardClock(HOSTED, NOON)).toBeUndefined();
  expect(shardClock({ ...HOSTED, CI_MIDNIGHT_PROOF: 'true' }, NOON)?.toISOString()).toBe(NEXT_MIDDAY);
  // ci.yml passes `false` in every run that is no proof.
  expect(shardClock({ ...HOSTED, CI_MIDNIGHT_PROOF: 'false' }, NOON)).toBeUndefined();
  for (const environment of [{}, { RUNNER_ENVIRONMENT: 'self-hosted' }])
    for (const proof of ['false', 'true'])
      expect(shardClock({ ...environment, CI_MIDNIGHT_PROOF: proof }, NEAR_MIDNIGHT)).toBeUndefined();
});

test('a midnight proof never runs on a branch that ships', () => {
  expect(isMidnightProof({ CI_MIDNIGHT_PROOF: 'true', GITHUB_REF_NAME: 't3/proof' })).toBe(true);
  for (const branch of ['main', 'production']) {
    expect(() => isMidnightProof({ CI_MIDNIGHT_PROOF: 'true', GITHUB_REF_NAME: branch })).toThrow(
      `A midnight proof run never runs on ${branch}.`,
    );
    expect(isMidnightProof({ CI_MIDNIGHT_PROOF: 'false', GITHUB_REF_NAME: branch })).toBe(false);
  }
});

/** Runs a shard on `clock` and returns its verdict beside every step in order. */
async function shard(
  clock: Date | undefined,
  outcomes: { set?: boolean; restore?: boolean; work?: () => Promise<boolean> },
): Promise<{ passed: boolean | string; steps: string[] }> {
  const steps: string[] = [];
  const passed = await onShardClock(
    clock,
    async (...args) => {
      steps.push(args.join(' '));
      return outcomes[args[0]] ?? true;
    },
    async () => {
      steps.push('groups');
      return outcomes.work ? outcomes.work() : true;
    },
  ).catch((error: unknown) => String(error));
  return { passed, steps };
}

test('a shard away from midnight runs its groups on the real clock', async () => {
  expect(await shard(undefined, {})).toEqual({ passed: true, steps: ['groups'] });
});

test('the real clock comes back however the groups end, and a clock that failed to move or return fails the shard', async () => {
  const clock = new Date(NEXT_MIDDAY);
  const whole = [`set ${NEXT_MIDDAY}`, 'groups', 'restore'];
  expect(await shard(clock, {})).toEqual({ passed: true, steps: whole });
  expect(await shard(clock, { work: async () => false })).toEqual({ passed: false, steps: whole });
  const crash = async (): Promise<boolean> => {
    throw new Error('verify crashed');
  };
  expect(await shard(clock, { work: crash })).toEqual({ passed: 'Error: verify crashed', steps: whole });
  // A group on a clock that did not move could meet midnight, so none runs.
  expect(await shard(clock, { set: false })).toEqual({
    passed: false,
    steps: [`set ${NEXT_MIDDAY}`, 'restore'],
  });
  expect(await shard(clock, { restore: false })).toEqual({ passed: false, steps: whole });
});
