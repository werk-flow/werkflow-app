// Rule test: two passing skeleton runs must still expose changed known keys and missing captures.
import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { temporaryDirectory } from '../temporary-directory';
import { writeJsonAtomically } from '../runner/file-lock';
import { compareSkeletonMeasurements, SKELETON_EVIDENCE_DIRECTORY } from './comparison';

const key = 'admin|/dashboard|page|375|dark|';
const move = `${key}move:content:1`;
const geometry = `${key}geometry:content:1`;

function run(records: { key: string; breaches: string[]; mayAppear?: string[] }[]): string {
  const directory = temporaryDirectory('skeleton-key-comparison-');
  for (const [index, record] of records.entries())
    writeJsonAtomically(resolve(directory, SKELETON_EVIDENCE_DIRECTORY, `${index}.json`), record);
  return directory;
}

test('key order and repeated keys do not create a stability difference', () => {
  const left = run([{ key, breaches: [move, geometry] }]);
  const right = run([{ key, breaches: [geometry, move, move] }]);
  expect(compareSkeletonMeasurements(left, right)).toEqual({
    captures: 1,
    changes: [],
    unknown: [],
    missing: [],
    unprovenOptional: [],
  });
});

test('a known move changing between passing runs is reported', () => {
  const left = run([{ key, breaches: [move, geometry] }]);
  const right = run([{ key, breaches: [geometry] }]);
  expect(compareSkeletonMeasurements(left, right).changes).toEqual([
    { key, missing: null, removed: [move], added: [] },
  ]);
});

test('a missing clean capture and duplicate capture both refuse a clean comparison', () => {
  const other = 'employee|/dashboard|page|375|dark|';
  const left = run([
    { key, breaches: [] },
    { key: other, breaches: [] },
  ]);
  const right = run([{ key, breaches: [] }]);
  expect(compareSkeletonMeasurements(left, right).changes).toEqual([
    { key: other, missing: 'right', removed: [], added: [] },
  ]);
  expect(() =>
    compareSkeletonMeasurements(
      run([
        { key, breaches: [] },
        { key, breaches: [] },
      ]),
      right,
    ),
  ).toThrow('Duplicate geometry capture');
});

test('only a baseline-listed optional key with boundary provenance may be absent', () => {
  const absent = run([{ key, breaches: [geometry] }]);
  const present = run([{ key, breaches: [geometry, move], mayAppear: [move] }]);
  const baseline = { keys: [geometry, move], mayAppear: [move] };
  expect(compareSkeletonMeasurements(absent, present, baseline)).toEqual({
    captures: 1,
    changes: [],
    unknown: [],
    missing: [],
    unprovenOptional: [],
  });
  expect(compareSkeletonMeasurements(absent, present, { keys: [geometry], mayAppear: [] }).unknown).toEqual([
    move,
  ]);
  const unproven = run([{ key, breaches: [geometry, move] }]);
  expect(compareSkeletonMeasurements(absent, unproven, baseline).unprovenOptional).toEqual([move]);
});
