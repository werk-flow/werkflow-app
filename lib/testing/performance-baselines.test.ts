// Rule test: no reference exceeds the budget of its scenario.
import { expect, test } from 'bun:test';

import { MEASUREMENT_VERSION, MEASURED_SCENARIOS, validateMeasuredScenarios } from './measured-scenarios';
import {
  compareToBaseline,
  readPerformanceBaselines,
  validatePerformanceBaselines,
  findBaseline,
  type PerformanceBaseline,
} from './performance-baselines';
import { performanceContextFixture } from './fixtures/performance';

const tolerance = { relative: 0.25, absoluteMs: 250 };
const baseline: PerformanceBaseline = {
  scenarioId: 'calendar.board.cold-open',
  scenarioVersion: 1,
  profile: 'typical',
  backend: 'local',
  context: performanceContextFixture,
  referenceMs: 1_000,
  samples: [980, 1_000, 1_020],
  source: { runKey: 'run-1', runKeys: ['run-1'], buildId: 'build-1', recordedAt: '2026-09-08T09:00:00.000Z' },
  review: { reason: 'initial calibration', reviewedAt: '2026-09-08T09:30:00.000Z' },
};

test('the committed registry and baseline file are internally consistent', () => {
  expect(validateMeasuredScenarios()).toEqual([]);
  const baselines = readPerformanceBaselines();
  expect(validatePerformanceBaselines(baselines, MEASURED_SCENARIOS)).toEqual([]);
  // A required comparison without a committed baseline would block every run; the
  // registry may only require a comparison once the baseline exists.
  for (const scenario of MEASURED_SCENARIOS.filter((entry) => entry.comparison === 'required')) {
    expect(
      baselines.baselines.some(
        (entry) => entry.scenarioId === scenario.id && entry.scenarioVersion === scenario.version,
      ),
    ).toBe(true);
  }
});

test('above a reference of one second the relative tolerance decides what regressed', () => {
  const compare = (measuredMs: number) =>
    compareToBaseline({
      measuredMs,
      baseline: { ...baseline, referenceMs: 2_000 },
      tolerance,
      measurementVersion: MEASUREMENT_VERSION,
    }).status;
  expect(compare(2_490)).toBe('within');
  expect(compare(2_510)).toBe('regressed');
});

test('a baseline slower than the budget is rejected', () => {
  const scenarios = MEASURED_SCENARIOS;
  const slow = {
    version: 1 as const,
    measurementVersion: MEASUREMENT_VERSION,
    tolerance,
    baselines: [{ ...baseline, referenceMs: 6_000 }],
  };
  expect(validatePerformanceBaselines(slow, scenarios)[0]).toContain('exceeds the 5000ms budget');
});

test('a baseline of another machine does not compare', () => {
  const baselines = {
    version: 1 as const,
    measurementVersion: MEASUREMENT_VERSION,
    tolerance,
    baselines: [baseline],
  };
  const input = {
    baselines,
    scenarioId: baseline.scenarioId,
    scenarioVersion: baseline.scenarioVersion,
    profile: baseline.profile,
    backend: baseline.backend,
    context: performanceContextFixture,
  };
  expect(findBaseline(input)).toEqual(baseline);
  const context = { ...performanceContextFixture, cpuModel: 'different-cpu' };
  expect(findBaseline({ ...input, context })).toBeUndefined();
});
