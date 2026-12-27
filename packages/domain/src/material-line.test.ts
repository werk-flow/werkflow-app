import { expect, test } from 'bun:test';
import { openMaterialQuantity, proposedMaterialQuantity } from './material-line';

const line = { plannedQuantity: 4, takenQuantity: 0.3, usedQuantity: 0.1, returnedQuantity: 0 };

test('what is taken and neither used nor returned is still open, in thousandths and never below zero', () => {
  expect(openMaterialQuantity(line)).toBe(0.2);
  expect(openMaterialQuantity({ ...line, returnedQuantity: 5 })).toBe(0);
});

test('a take proposes what the plan still misses, a use and a return what is open, and each 1 without it', () => {
  expect(proposedMaterialQuantity('take', { ...line, takenQuantity: 1 })).toBe(3);
  expect(proposedMaterialQuantity('take', { ...line, takenQuantity: 9 })).toBe(1);
  expect(proposedMaterialQuantity('use', line)).toBe(0.2);
  expect(proposedMaterialQuantity('return', { ...line, usedQuantity: 0.3 })).toBe(1);
  expect(proposedMaterialQuantity('take', undefined)).toBe(1);
});
