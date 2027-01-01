import { expect, test } from 'bun:test';
import { validateDialogRows, type MaterialDialogRow } from '@/components/inventar/job-material-dialog-model';
import { isUuid } from '@/lib/validation/uuid';

const initial: MaterialDialogRow = {
  key: 'row',
  operationId: crypto.randomUUID(),
  lineId: null,
  itemId: 'item',
  locationId: '',
  quantity: '2',
  notes: 'pipe',
  takenQuantity: 0,
  returnedQuantity: 0,
};

function plan(row: MaterialDialogRow) {
  const result = validateDialogRows({
    mode: 'plan',
    rows: [row],
    search: '',
    error: null,
    catalogOpen: true,
  });
  if (!result.ok || !result.rows[0]) throw new Error('Expected one valid plan');
  return result.rows[0];
}

test('a plan compares the quantity, location and note the database saves', () => {
  const first = plan(initial);
  expect(first.row.operationId).toBe(initial.operationId);
  const retry = plan({ ...first.row, quantity: '2,0004', locationId: '__no_location__', notes: ' pipe ' });
  expect(retry.quantity).toBe(2);
  expect(retry.row.operationId).toBe(initial.operationId);
});

test('each changed plan gets a new id that survives another lost answer', () => {
  const first = plan(initial);
  for (const change of [
    { itemId: 'other' },
    { locationId: 'other' },
    { quantity: '2,001' },
    { notes: 'other' },
  ]) {
    const retry = plan({ ...first.row, ...change });
    expect(isUuid(retry.row.operationId)).toBe(true);
    expect(retry.row.operationId).not.toBe(initial.operationId);
    expect(plan(retry.row).row.operationId).toBe(retry.row.operationId);
  }
});
