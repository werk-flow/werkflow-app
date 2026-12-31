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

  test('pin the seed and run count when nothing is set, so a pull request run never flakes', () => {
    expect(propertyRunSettings({}, noRandom)).toEqual({
      seed: PINNED_PROPERTY_SEED,
      numRuns: PINNED_PROPERTY_RUNS,
    });
  });

  test('draw a fresh seed only when asked for one', () => {
    expect(propertyRunSettings({ WERKFLOW_PROPERTY_SEED: 'random' }, () => 42).seed).toBe(42);
  });
});
