import { describe, expect, spyOn, test } from 'bun:test';
import type { FC, PropsWithChildren } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  buildDialogRow,
  itemFromLine,
  materialDialogCatalog,
  type MaterialDialogRow,
  type MaterialDialogState,
} from '@/components/inventar/job-material-dialog-model';
import { fieldMaterialLine } from '@/components/inventar/job-material-line-row';
import { MaterialSelectionDialog } from '@/components/inventar/job-material-selection-dialog';
import * as dialogShell from '@/components/ui/dialog';
import type { JobMaterialLine } from '@/lib/inventory/types';

function dialogRow(patch: Partial<MaterialDialogRow> = {}): MaterialDialogRow {
  return {
    key: 'line-1',
    operationId: '00000000-0000-4000-8000-000000000001',
    lineId: 'line-1',
    itemId: 'item-1',
    locationId: 'location-1',
    quantity: '2',
    notes: '',
    takenQuantity: 0,
    returnedQuantity: 0,
    ...patch,
  };
}

function dialog(patch: Partial<MaterialDialogState>): MaterialDialogState {
  return { mode: 'take', rows: [], search: '', error: null, catalogOpen: false, ...patch };
}

describe('the material dialog catalog', () => {
  test('a take opened on a planned line offers „Weiteres Material“, which opens the catalog beside it', () => {
    expect(materialDialogCatalog(dialog({ rows: [dialogRow()] }))).toBe('collapsed');
    expect(materialDialogCatalog(dialog({ rows: [dialogRow()], catalogOpen: true }))).toBe('catalog');
  });

  test('a return and an edit with bookings keep their item', () => {
    expect(materialDialogCatalog(dialog({ mode: 'return', rows: [dialogRow({ takenQuantity: 2 })] }))).toBe(
      'locked',
    );
    expect(materialDialogCatalog(dialog({ mode: 'edit', rows: [dialogRow({ takenQuantity: 2 })] }))).toBe(
      'locked',
    );
    expect(materialDialogCatalog(dialog({ mode: 'edit', rows: [dialogRow()] }))).toBe('catalog');
  });
});

const takenLine: JobMaterialLine = {
  id: 'line-1',
  jobId: 'job-1',
  projectId: null,
  itemId: 'item-1',
  itemName: 'Flachheizkörper Typ 22',
  itemType: 'material',
  unit: 'piece',
  categoryName: null,
  preferredLocationId: 'location-1',
  preferredLocationName: 'Hauptlager',
  plannedQuantity: 2,
  takenQuantity: 2,
  usedQuantity: 0,
  returnedQuantity: 0,
  billableQuantity: 0,
  isBillable: false,
  isUnplanned: false,
  status: 'taken',
  notes: null,
  availableQuantity: 0,
  reservations: [],
  reservationShortened: false,
  stockByPlace: [],
};

/** The line's visible text: class names such as `px-2` must not count as a „-2“. */
function renderLine(line: JobMaterialLine): string {
  return textOf(
    renderToStaticMarkup(
      fieldMaterialLine({
        line,
        pending: null,
        locations: [],
        onTake: () => {},
        onUse: () => {},
        onReturn: () => {},
        onEdit: () => {},
        onDelete: () => {},
      }),
    ),
  );
}

function textOf(markup: string): string {
  return markup.replace(/<[^>]+>/g, ' ');
}

describe('a booked material line', () => {
  test('a take reads as the taken quantity, never as a signed shortage', () => {
    const markup = renderLine(takenLine);
    expect(markup).toContain('2 Stück entnommen');
    expect(markup).not.toContain('-2');
    expect(markup).not.toContain('Noch draußen');
    expect(markup).not.toContain('noch offen');
  });

  test('taken, used and returned read as one line of facts with what is still open', () => {
    const markup = renderLine({ ...takenLine, takenQuantity: 5, usedQuantity: 2, returnedQuantity: 1 });
    expect(markup).toContain('5 Stück entnommen · 2 Stück verbraucht · 1 Stück zurück · 2 Stück noch offen');
    expect(markup).not.toContain('+1');
  });

  test('a line with nothing left open names no open quantity', () => {
    const markup = renderLine({ ...takenLine, usedQuantity: 1, returnedQuantity: 1 });
    expect(markup).toContain('2 Stück entnommen · 1 Stück verbraucht · 1 Stück zurück');
    expect(markup).not.toContain('noch offen');
  });

  test('a field worker sees no billing figure', () => {
    expect(renderLine({ ...takenLine, billableQuantity: 2 })).not.toContain('Abrechenbar');
  });
});

describe('the material search', () => {
  function takeDialog(isAdminOrManager: boolean, selected = false): string {
    const item = itemFromLine(takenLine);
    item.stockByLocation = [{ locationId: 'location-1', locationName: 'Hauptlager', quantityOnHand: 0 }];
    // Render the dialog inline because a server render has no portal target.
    const shell: { DialogContent: FC<PropsWithChildren> } = dialogShell;
    const content = spyOn(shell, 'DialogContent').mockImplementation(({ children }) => <>{children}</>);
    try {
      return renderToStaticMarkup(
        <MaterialSelectionDialog
          open
          onOpenChange={() => {}}
          dialog={dialog({ rows: selected ? [buildDialogRow(item, [], 'take', takenLine)] : [] })}
          setDialog={() => {}}
          items={[item]}
          locations={[]}
          canReportShortage
          catalogFailure={null}
          isSaving={false}
          isAdminOrManager={isAdminOrManager}
          isSearching={false}
          searchFailed={false}
          onRetrySearch={() => {}}
          onSave={() => {}}
        />,
      );
    } finally {
      content.mockRestore();
    }
  }

  test('an empty preferred warehouse offers a way to report the shortage and no booking', () => {
    const markup = takeDialog(false, true);
    expect(markup).not.toContain('location-1');
    expect(markup).toContain('Kein Lager');
    expect(markup).toContain('Blocker');
    expect(markup).not.toContain('type="submit"');
  });

  test('a take skips an empty preferred warehouse when another has stock', () => {
    const item = itemFromLine(takenLine);
    item.stockByLocation = [
      { locationId: 'location-1', locationName: 'Hauptlager', quantityOnHand: 0 },
      { locationId: 'bus', locationName: 'Bus 1', quantityOnHand: 2 },
    ];
    expect(buildDialogRow(item, [], 'take', takenLine).locationId).toBe('bus');
  });

  test('a field worker is never offered a supplier search', () => {
    const field = takeDialog(false);
    expect(field).toContain('Artikel, SKU, Barcode, Lager suchen…');
    expect(field).not.toContain('Lieferant');
    expect(takeDialog(true)).toContain('Lieferant');
  });
});
