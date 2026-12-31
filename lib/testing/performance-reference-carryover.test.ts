// Rule test: a carried-over reference keeps the measured code its review saw.
// The change that adds an entry proves it; this test only proves each entry still re-keys a reference.
import { expect, test } from 'bun:test';

import baselineFile from './performance-baselines.json';
import { MEASUREMENT_VERSION } from './measured-scenarios';
import {
  carryOverReferences,
  readReferenceCarryover,
  type PerformanceBaselines,
} from './performance-baselines';
import { performanceContextFixture } from './fixtures/performance';

test('every carry-over entry re-keys a reviewed reference; a stale entry is deleted', () => {
  const recorded = baselineFile.baselines.map(
    (baseline) => `${baseline.scenarioId}@${baseline.context.measurementDigest}`,
  );
  const stale = readReferenceCarryover()
    .entries.map((entry) => `${entry.scenarioId}@${entry.fileDigest}`)
    .filter((key) => !recorded.includes(key));
  expect(stale).toEqual([]);
});
