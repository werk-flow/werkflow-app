import { describe, expect, test } from 'bun:test';
import { PINNED_PROPERTY_RUNS, PINNED_PROPERTY_SEED, propertyRunSettings } from './property-runs';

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

  test('draw a fresh seed and more runs when asked for them', () => {
    const asked = { WERKFLOW_PROPERTY_SEED: 'random', WERKFLOW_PROPERTY_RUNS: '2000' };
    expect(propertyRunSettings(asked, () => 42)).toEqual({ seed: 42, numRuns: 2000 });
  });

  test('refuse zero runs, which would pass every property without one input', () => {
    expect(() => propertyRunSettings({ WERKFLOW_PROPERTY_RUNS: '0' }, noRandom)).toThrow('positive integer');
  });
});
