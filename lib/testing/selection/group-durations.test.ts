// The packing hint counts the tests a component area gained since its seconds were recorded.
import { expect, test } from 'bun:test';
import { withTestGrowth, type GroupDurations } from './group-durations';

test('a component area that gained tests counts longer, and one that lost tests never shorter', () => {
  const recorded: GroupDurations = {
    source: 'earlier runs',
    defaultSeconds: 90,
    groups: { 'ui:contracts:work': 300, 'ui:contracts:time': 200, 'golden:gg-00': 30 },
    componentTests: { 'ui:contracts:work': 100, 'ui:contracts:time': 100 },
  };
  const declared = { 'ui:contracts:work': 150, 'ui:contracts:time': 80 };
  expect(withTestGrowth(recorded, declared).groups).toEqual({
    'ui:contracts:work': 450,
    'ui:contracts:time': 200,
    'golden:gg-00': 30,
  });
});
