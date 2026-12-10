import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PINNED_PROPERTY_RUNS, PINNED_PROPERTY_SEED, propertyRunSettings } from './property-runs';
import { temporaryDirectory } from './temporary-directory';

const noRandom = (): number => {
  throw new Error('a pinned run draws no random seed');
};

describe('property run settings', () => {
  test('the replay command preserves the random seed and a run count above the manual default', () => {
    const probe = join(temporaryDirectory('property-replay-'), 'probe.test.ts');
    writeFileSync(probe, 'import { test } from "bun:test"; test("preload probe", () => {});');
    const run = spawnSync(process.execPath, ['test', probe], {
      cwd: resolve(import.meta.dir, '../..'),
      encoding: 'utf8',
      env: { ...process.env, WERKFLOW_PROPERTY_SEED: 'random', WERKFLOW_PROPERTY_RUNS: '2100' },
    });
    const output = run.stdout + run.stderr;
    expect(run.status, output).toBe(0);
    const seed = output.match(/\[properties\] seed (\d+), 2100 runs per property/)?.[1];
    expect(seed).toBeDefined();
    expect(output).toContain(
      `Replay: WERKFLOW_PROPERTY_RUNS=2100 WERKFLOW_PROPERTY_SEED=${seed} bun run test:properties`,
    );
  });

  test('pin the seed and run count when nothing is set, so a pull request run never flakes', () => {
    expect(propertyRunSettings({}, noRandom)).toEqual({
      seed: PINNED_PROPERTY_SEED,
      numRuns: PINNED_PROPERTY_RUNS,
    });
  });

  test('replay a reported seed and take a raised run count', () => {
    expect(
      propertyRunSettings({ WERKFLOW_PROPERTY_SEED: '1587307876', WERKFLOW_PROPERTY_RUNS: '2000' }, noRandom),
    ).toEqual({ seed: 1_587_307_876, numRuns: 2000 });
  });

  test('replay any seed fast-check reports, zero and negatives included', () => {
    for (const seed of [0, -1, -(2 ** 31), 2 ** 31 - 1])
      expect(propertyRunSettings({ WERKFLOW_PROPERTY_SEED: String(seed) }, noRandom).seed).toBe(seed);
  });

  test('draw a fresh seed only when asked for one', () => {
    expect(propertyRunSettings({ WERKFLOW_PROPERTY_SEED: 'random' }, () => 42).seed).toBe(42);
  });

  test('refuse a malformed value instead of falling back to the pinned run', () => {
    for (const value of ['', 'abc', '-1', '0', '1.5', '1e3'])
      expect(() => propertyRunSettings({ WERKFLOW_PROPERTY_RUNS: value }, noRandom)).toThrow(
        'positive integer',
      );
    for (const seed of ['seed', '1.5', String(2 ** 31), '', '-'])
      expect(() => propertyRunSettings({ WERKFLOW_PROPERTY_SEED: seed }, noRandom)).toThrow('32-bit integer');
  });
});
