// The packing hint learns from passed CI results only, and keeps every registered group.
import { expect, test } from 'bun:test';
import type { CiResult } from '../ci/results';
import {
  fullRunGroupResults,
  refreshGroupDurations,
  withTestGrowth,
  type GroupDurations,
} from './group-durations';

const current: GroupDurations = {
  source: 'earlier runs',
  defaultSeconds: 90,
  groups: { 'golden:gg-00': 30, 'audit:lab:office': 140, 'audit:retired': 50 },
  componentTests: {},
};
const result = (groupId: string, status: string, seconds: number) => ({
  groupId,
  status,
  durationMs: seconds * 1000,
});

test('a component area that gained tests counts longer until its next recording, never shorter', () => {
  const recorded: GroupDurations = {
    ...current,
    groups: { 'ui:contracts:work': 300, 'ui:contracts:time': 200, 'golden:gg-00': 30 },
    componentTests: { 'ui:contracts:work': 100, 'ui:contracts:time': 100 },
  };
  const declared = { 'ui:contracts:work': 150, 'ui:contracts:time': 80 };
  expect(withTestGrowth(recorded, declared).groups).toEqual({
    'ui:contracts:work': 450,
    'ui:contracts:time': 200,
    'golden:gg-00': 30,
  });
  // Only the area with a new median takes the new count: the other's seconds stand for its old tests.
  const refreshed = refreshGroupDurations({
    current: recorded,
    results: [result('ui:contracts:work', 'passed', 440)],
    registered: ['ui:contracts:work', 'ui:contracts:time'],
    declared,
    source: 'new runs',
  });
  expect(refreshed.groups).toEqual({ 'ui:contracts:time': 200, 'ui:contracts:work': 440 });
  expect(refreshed.componentTests).toEqual({ 'ui:contracts:time': 100, 'ui:contracts:work': 150 });
});
