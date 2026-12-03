import { expect, test } from 'bun:test';

import { defaultPlanAction } from './replacement-plan-choice';

test('a plan of the replaced device alone ends with it by default', () => {
  expect(defaultPlanAction({ coversOtherEquipment: false })).toBe('end');
});

test('a plan that also covers other Anlagen moves to the successor by default instead of ending theirs', () => {
  expect(defaultPlanAction({ coversOtherEquipment: true })).toBe('carry');
});
