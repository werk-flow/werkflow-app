import { expect, test } from 'bun:test';
import * as dialog from '@/components/inventar/job-material-dialog-model';
import { buildPlannedMaterialLineDraft } from '@/lib/inventory/material-line-echo';

const line = buildPlannedMaterialLineDraft(
  { id: 'line', jobId: 'job', projectId: null },
  {
    item: {
      id: 'pipe',
      itemType: 'material',
      name: 'Rohr',
      unit: 'meter',
      internalSku: null,
      manufacturer: null,
      supplierName: null,
      supplierArticleNumber: null,
      primaryBarcode: null,
      categoryName: null,
      isBillable: true,
      availableQuantity: 20,
      stockByLocation: [],
    },
    plannedQuantity: 5,
    notes: '',
    preferredLocationId: 'lager',
    preferredLocationName: 'Hauptlager',
  },
);
const item = dialog.itemFromLine(line);
const opened = dialog.buildDialogRow(item, [], 'edit', line);

function edits(row: dialog.MaterialDialogRow) {
  const validated = dialog.validateDialogRows({
    mode: 'edit',
    rows: [row],
    search: '',
    error: null,
    catalogOpen: false,
  });
  if (!validated.ok) throw new Error(validated.error);
  return validated.rows.map((entry) => entry.edit);
}

test('a note correction leaves the current article, Lager and quantity in the list', () => {
  const row = { ...opened, quantity: '5,000', notes: ' Keller ' };
  const [edit] = edits(row);
  expect(edit).toEqual({ lineId: line.id, notes: ' Keller ', expected: { notes: null } });
  if (!edit) throw new Error('missing note edit');
  const current = {
    ...line,
    itemId: 'other',
    itemName: 'Bogen',
    plannedQuantity: 12,
    preferredLocationId: null,
    preferredLocationName: null,
  };
  expect(dialog.materialEditEcho(current, edit, [item], [])).toEqual({ ...current, notes: 'Keller' });
  expect(edits(row)).toEqual([edit]);
});

test('the same quantity, empty note and no Lager leave nothing to book', () => {
  const row = dialog.buildDialogRow(item, [], 'edit', { ...line, preferredLocationId: null });
  expect(edits({ ...row, quantity: '5,0' })).toHaveLength(0);
});

test('a fourth decimal and outer blanks the save drops are no change', () => {
  const row = dialog.buildDialogRow(item, [], 'edit', { ...line, notes: 'Bad' });
  expect(edits({ ...row, quantity: '5,0004', notes: 'Bad ' })).toHaveLength(0);
  expect(edits({ ...row, quantity: '5,0004', notes: 'Keller' })).toEqual([
    { lineId: line.id, notes: 'Keller', expected: { notes: 'Bad' } },
  ]);
  const padded = dialog.buildDialogRow(item, [], 'edit', { ...line, notes: ' Bad ' });
  expect(edits(padded)).toHaveLength(0);
  expect(edits({ ...padded, notes: 'Bad' })).toEqual([
    { lineId: line.id, notes: 'Bad', expected: { notes: ' Bad ' } },
  ]);
});

test('preselected values compare against the original zero and null', () => {
  const row = dialog.buildDialogRow(
    item,
    [
      {
        id: 'lager',
        name: 'Hauptlager',
        parentLocationId: null,
        description: null,
        locationType: 'storage',
        sortOrder: 0,
        isActive: true,
      },
    ],
    'edit',
    { ...line, plannedQuantity: 0, preferredLocationId: null },
  );
  expect(edits(row)).toEqual([
    {
      lineId: line.id,
      plannedQuantity: 1,
      preferredLocationId: 'lager',
      expected: { plannedQuantity: 0, preferredLocationId: null },
    },
  ]);
});

test('replacing the article and clearing its Lager keep the opened values on a second press', () => {
  const replacement = { ...item, id: 'other', name: 'Bogen', isBillable: false };
  const [row] = dialog.addItemToDialogRows([opened], replacement, {
    locations: [],
    mode: 'edit',
    canAddMultiple: false,
  });
  if (!row) throw new Error('missing edit row');
  const [edit] = edits(row);
  expect(edit).toEqual({
    lineId: line.id,
    itemId: replacement.id,
    preferredLocationId: null,
    expected: { itemId: item.id, preferredLocationId: 'lager' },
  });
  if (!edit) throw new Error('missing article edit');
  const current = { ...line, notes: ' Bad ', plannedQuantity: 12 };
  expect(dialog.materialEditEcho(current, edit, [replacement], [])).toEqual({
    ...current,
    itemId: replacement.id,
    itemName: replacement.name,
    preferredLocationId: null,
    preferredLocationName: null,
  });
  expect(edits(row)).toEqual([edit]);
});
