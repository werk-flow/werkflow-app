// Component areas run in the fewest Components jobs that each end inside the job's timeout.
// check:changed scans lib/testing/selection/group-durations.json tests/{ui-contracts,golden}/**/*.spec.ts {lib,packages}/**/*.test.{ts,tsx,mjs} apps/mobile/src/**/*.test.{ts,tsx}
import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { CI_DAG } from '../ci/dag';
import { AGENT_CUTOFF_SECONDS } from '../date-lookahead';
import { COMPONENT_SHARD_SECONDS, componentShards } from './ci-plan';
import { groupSecondsOf, readGroupDurations, type GroupDurations } from './group-durations';
import { getTestGroups } from './test-groups';

const repositoryRoot = resolve(import.meta.dir, '../../..');

test('packing puts the longest group first onto the lightest shard, and packs a selection alike in any order', () => {
  const seconds = { a: 500, b: 400, c: 300, d: 300, e: 200, f: 100 };
  const ids = Object.keys(seconds);
  const recorded: GroupDurations = { source: 'test', defaultSeconds: 60, groups: seconds };
  const shards = componentShards(ids, recorded);
  // 1,800 s fill three 600 s jobs. a → 1 (500), b → 2 (400), c → 3 (300), d → 3 (600), e → 2 (600), f → 1 (600).
  expect(shards).toEqual([
    { shard: 1, groups: 'a,f' },
    { shard: 2, groups: 'b,e' },
    { shard: 3, groups: 'c,d' },
  ]);
  const membership = (packed: { groups: string }[]): string[][] =>
    packed.map((shard) => shard.groups.split(',').sort());
  expect(membership(componentShards([...ids].reverse(), recorded))).toEqual(membership(shards));
  expect(componentShards(ids, recorded)).toEqual(shards);
});

/**
 * GitHub's runners took up to this many times a component area's median in the full runs the
 * durations come from (`ui:contracts:shell`, 382 s against 240 s, growth included), and a job
 * spends about this long outside its tests: checkout, install, Playwright, the job body.
 */
const SLOWEST_RUNNER_FACTOR = 1.6;
const COMPONENT_JOB_SETUP_SECONDS = 60;

test('every shard of a full component set ends inside the Components timeout on the slowest runner', () => {
  const recorded = readGroupDurations(repositoryRoot);
  const areas = getTestGroups(repositoryRoot)
    .filter((entry) => entry.kind === 'ui')
    .map((entry) => entry.id);
  const full = componentShards(areas, recorded);
  expect(full.flatMap((shard) => shard.groups.split(',')).sort()).toEqual([...areas].sort());
  // An area above COMPONENT_SHARD_SECONDS gets a job of its own and still fails here: split its specs.
  const seconds = groupSecondsOf(recorded);
  for (const { groups } of full)
    expect(
      groups.split(',').reduce((sum, id) => sum + seconds(id), 0),
      groups,
    ).toBeLessThanOrEqual(COMPONENT_SHARD_SECONDS);
  expect(COMPONENT_SHARD_SECONDS * SLOWEST_RUNNER_FACTOR + COMPONENT_JOB_SETUP_SECONDS).toBeLessThan(
    CI_DAG.components.timeoutMinutes * 60,
  );
  expect(componentShards(['ui:contracts:customers'], recorded)).toEqual([
    { shard: 1, groups: 'ui:contracts:customers' },
  ]);
  expect(componentShards([], recorded)).toEqual([]);
});

test('every component area ends before GitHub shuts down a date look-ahead runner past its certificate', () => {
  const seconds = groupSecondsOf(readGroupDurations(repositoryRoot));
  // Such a leg runs one area. An area that fails here needs its specs split.
  for (const { id } of getTestGroups(repositoryRoot).filter((entry) => entry.kind === 'ui'))
    expect(seconds(id) * SLOWEST_RUNNER_FACTOR, id).toBeLessThan(AGENT_CUTOFF_SECONDS);
});

test('component areas take the fewest jobs whose longest holds a job, at most one per area', () => {
  const recorded = (groups: Record<string, number>): GroupDurations => ({
    source: 'test',
    defaultSeconds: 60,
    groups,
  });
  const alike = (seconds: number): GroupDurations =>
    recorded({ a: seconds, b: seconds, c: seconds, d: seconds });
  const areas = ['a', 'b', 'c', 'd'];
  // 4 × 150 s fill one job exactly; 4 × 151 s need a second; 4 × 600 s take one job each, and so do 4 × 700 s.
  expect(componentShards(areas, alike(150))).toHaveLength(1);
  expect(componentShards(areas, alike(151))).toHaveLength(2);
  expect(componentShards(areas, alike(COMPONENT_SHARD_SECONDS))).toHaveLength(4);
  expect(componentShards(areas, alike(COMPONENT_SHARD_SECONDS + 100))).toHaveLength(4);
  // 1,200 s would fill two jobs, but no two of three 400 s areas share one.
  expect(componentShards(['a', 'b', 'c'], recorded({ a: 400, b: 400, c: 400 }))).toHaveLength(3);
});
