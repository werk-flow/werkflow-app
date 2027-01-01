// check:changed scans apps/mobile/e2e/flows/**
import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FLOW_PARTS, flowPlan } from '../e2e/flow-parts';

const actual = readdirSync(join(import.meta.dir, '../e2e/flows'));
const offline = 'today-offline.yaml';
const shell = 'shell.yaml';

test('each file runs in exactly one part, regardless of directory order, with only the shell repeated in the queue', () => {
  for (const names of [
    actual,
    ...[0, 1, 2, 17, 40].map((extra) => [
      shell,
      offline,
      ...Array.from({ length: FLOW_PARTS.length + extra }, (_, index) => `flow-${index}.yaml`),
    ]),
  ]) {
    const parts = FLOW_PARTS.map((part) => flowPlan(names, part, true));
    expect(parts.flatMap(({ flows }) => flows).sort()).toEqual(names.toSorted());
    expect(parts.flatMap(({ gestures }) => gestures)).toEqual([shell]);
    expect(parts.filter(({ checkStore }) => checkStore)).toHaveLength(1);
    for (const [index, { flows, gestures, checkStore }] of parts.entries()) {
      expect(checkStore).toBe(flows.at(-1) === offline);
      expect(gestures).toEqual(flows.includes(shell) ? [shell] : []);
      expect(flowPlan(names.toReversed(), index + 1, false)).toEqual({ flows, gestures: flows, checkStore });
    }
  }
});

// Minutes on Android with gestures, run 52945497018. Three buttons take as long again, beside about 14
// minutes for the build, and the job ends at 45 (.github/workflows/mobile.yml).
const MINUTES: Readonly<Record<string, number>> = {
  'work-report.yaml': 7,
  'dictation.yaml': 3.2,
  'visit-outcome.yaml': 2.2,
  'material.yaml': 1.9,
};

test('no part holds so much that Android reaches its time limit with both button bars', () => {
  for (const { flows } of FLOW_PARTS.map((part) => flowPlan(actual, part, false))) {
    const minutes = flows.reduce((sum, name) => sum + (MINUTES[name] ?? 1.3), 0);
    expect(minutes, flows.join(', ')).toBeLessThan(12);
  }
});

test('a full run keeps both bars and checks the store after the last flow', () => {
  const { flows, gestures, checkStore } = flowPlan(actual, undefined, false);
  expect(flows.toSorted()).toEqual(actual.toSorted());
  expect(flows.at(-1)).toBe(offline);
  expect(gestures).toEqual(flows);
  expect(checkStore).toBe(true);
});

test('no part can pass without the offline flow or shell in the folder, or with an invalid part number', () => {
  for (const part of FLOW_PARTS)
    for (const required of [offline, shell])
      expect(() =>
        flowPlan(
          actual.filter((name) => name !== required),
          part,
          true,
        ),
      ).toThrow(required);
  for (const part of [0, NaN, 1.5, FLOW_PARTS.length + 1])
    expect(() => flowPlan(actual, part, true)).toThrow('Unknown flow part');
});
