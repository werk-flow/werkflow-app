// Rule test: a carried-over reference keeps the measured code its review saw.
// The change that adds an entry proves it; the first test only proves that each entry still re-keys a reference.
import { expect, test } from 'bun:test';

import baselineFile from './performance-baselines.json';
import {
  carryOverReferences,
  performanceBaselinesSchema,
  readReferenceCarryover,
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
