// Rule test: a carried-over reference keeps the measured code its review saw.
// The change that adds an entry proves it; the first test only proves that each entry still re-keys a reference.
import { expect, test } from 'bun:test';

import { performanceContextFixture } from './fixtures/performance';
import { MEASUREMENT_VERSION } from './measured-scenarios';
import baselineFile from './performance-baselines.json';
import {
  carryOverReferences,
  performanceBaselinesSchema,
  readReferenceCarryover,
  type PerformanceBaselines,
} from './performance-baselines';

test('every carry-over entry re-keys a reviewed reference; a stale entry is deleted', () => {
  const recorded = baselineFile.baselines.map(
    (baseline) => `${baseline.scenarioId}@${baseline.context.measurementDigest}`,
  );
  const stale = readReferenceCarryover()
    .entries.map((entry) => `${entry.scenarioId}@${entry.fileDigest}`)
    .filter((key) => !recorded.includes(key));
  expect(stale).toEqual([]);
});

test('an entry of another digest or another scenario re-keys nothing', () => {
  const baselines = performanceBaselinesSchema.parse(baselineFile);
  const [first] = baselines.baselines;
  if (!first) throw new Error('The wall-clock references are empty.');
  const measuredTestDigest = 'b'.repeat(64);
  const entries = [
    { scenarioId: first.scenarioId, fileDigest: 'a'.repeat(64), measuredTestDigest },
    { scenarioId: 'another.scenario', fileDigest: first.context.measurementDigest, measuredTestDigest },
  ];
  expect(carryOverReferences(baselines, { reason: 'r', entries })).toEqual(baselines);
});

test('carry-over re-keys only the matching scenario and digest and keeps every reviewed value', () => {
  const baseline = {
    scenarioId: 'customers.list.open',
    scenarioVersion: 1,
    profile: 'typical' as const,
    backend: 'local' as const,
    context: { ...performanceContextFixture, measurementDigest: 'a'.repeat(64) },
    referenceMs: 800,
    samples: [790, 800, 810],
    source: {
      runKey: 'run-1',
      runKeys: ['run-1'],
      buildId: 'build-1',
      recordedAt: '2026-10-02T20:44:50.360Z',
    },
    review: { reason: 'reviewed', reviewedAt: '2026-10-02T21:08:36.820Z' },
  };
  const baselines: PerformanceBaselines = {
    version: 1,
    measurementVersion: MEASUREMENT_VERSION,
    tolerance: { relative: 0.25, absoluteMs: 250 },
    baselines: [baseline, { ...baseline, scenarioId: 'jobs.list.open' }],
  };
  const carried = carryOverReferences(baselines, {
    reason: 'narrowed',
    entries: [
      { scenarioId: 'customers.list.open', fileDigest: 'a'.repeat(64), measuredTestDigest: 'b'.repeat(64) },
    ],
  });
  expect(carried.baselines[0]).toEqual({
    ...baseline,
    context: { ...baseline.context, measurementDigest: 'b'.repeat(64) },
  });
  expect(carried.baselines[1]).toEqual({ ...baseline, scenarioId: 'jobs.list.open' });
});
