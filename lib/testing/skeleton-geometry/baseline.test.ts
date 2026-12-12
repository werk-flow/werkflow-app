// Rule test: an optional exception needs boundary provenance; new optional defects still fail.
import { expect, test } from 'bun:test';
import { baselineFailures } from './baseline';

const key = 'employee|/zeiterfassung|page|1280|dark|';
const geometry = `${key}geometry:content:0`;
const replacement = `${key}replacement:content:1`;
const baseline = { keys: [geometry, replacement], mayAppear: [replacement] };

test('exact keys stay exact and known optional keys may be absent or witnessed', () => {
  expect(baselineFailures({ key, breaches: [geometry], mayAppear: [] }, baseline)).toEqual({
    unknown: [],
    missing: [],
    unprovenOptional: [],
  });
  expect(baselineFailures({ key, breaches: baseline.keys, mayAppear: [replacement] }, baseline)).toEqual({
    unknown: [],
    missing: [],
    unprovenOptional: [],
  });
  expect(baselineFailures({ key, breaches: [], mayAppear: [] }, baseline).missing).toEqual([geometry]);
});

test('a new optional defect and a missing provenance witness both fail', () => {
  const unknown = `${key}geometry:content:3`;
  expect(
    baselineFailures({ key, breaches: [geometry, unknown], mayAppear: [unknown] }, baseline).unknown,
  ).toEqual([unknown]);
  expect(
    baselineFailures({ key, breaches: baseline.keys, mayAppear: [] }, baseline).unprovenOptional,
  ).toEqual([replacement]);
  expect(() => baselineFailures({ key, breaches: [], mayAppear: [unknown] }, baseline)).toThrow('subset');
});
