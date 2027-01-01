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
  test('the replay command preserves the random seed and the asked run count', () => {
    const probe = join(temporaryDirectory('property-replay-'), 'probe.test.ts');
    writeFileSync(
      probe,
      `import { test } from 'bun:test';
import fc from ${JSON.stringify(import.meta.resolve('fast-check'))};
test('preload probe', () => {
  let inputs = 0;
  fc.assert(fc.property(fc.integer(), () => void (inputs += 1)));
  console.log('inputs drawn: ' + inputs + ', seed ' + fc.readConfigureGlobal().seed);
});`,
    );
    const run = spawnSync(process.execPath, ['test', probe], {
      cwd: resolve(import.meta.dir, '../..'),
      encoding: 'utf8',
      env: { ...process.env, WERKFLOW_PROPERTY_SEED: 'random', WERKFLOW_PROPERTY_RUNS: '2100' },
    });
    const output = run.stdout + run.stderr;
    expect(run.status, output).toBe(0);
    const seed = output.match(/\[properties\] seed (\d+), 2100 runs per property/)?.[1];
    expect(output, 'the preload reports settings it does not use').toContain(
      `inputs drawn: 2100, seed ${seed}`,
    );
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

  test('draw a fresh seed and more runs when asked for them', () => {
    const asked = { WERKFLOW_PROPERTY_SEED: 'random', WERKFLOW_PROPERTY_RUNS: '2000' };
    expect(propertyRunSettings(asked, () => 42)).toEqual({ seed: 42, numRuns: 2000 });
  });

  test('refuse zero runs and a count that is no number, which pass every property without one input', () => {
    for (const value of ['0', 'abc'])
      expect(() => propertyRunSettings({ WERKFLOW_PROPERTY_RUNS: value }, noRandom)).toThrow(
        'positive integer',
      );
  });
});
