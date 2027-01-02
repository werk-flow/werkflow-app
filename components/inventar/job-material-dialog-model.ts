import { describeFailure } from '@werkflow/copy/action-messages';
import { openMaterialQuantity, proposedMaterialQuantity } from '@werkflow/domain/material-line';
import type { updateJobMaterialLine } from '@/lib/inventory/actions';
import { applyMaterialLinePlan } from '@/lib/inventory/material-line-echo';
import { toStoredQuantity } from '@/lib/inventory/stock-facts';
import type { InventoryLocation, InventoryPickerOption, JobMaterialLine } from '@/lib/inventory/types';
import { formatInventoryQuantity, INVENTORY_ITEM_TYPE_LABELS } from '@/lib/inventory/types';
import { formatDecimalDe, parseDecimalInput } from '@/lib/ui/decimal';
import { normalizeSearchText } from '@/lib/ui/search';

export { openMaterialQuantity };

export type MaterialDialogMode = 'plan' | 'take' | 'use' | 'return' | 'edit';

type MaterialLineValues = Pick<
  JobMaterialLine,
  'itemId' | 'preferredLocationId' | 'plannedQuantity' | 'notes'
>;

export const MISSING_MATERIAL_ITEM = 'Der Artikel zu dieser Materialposition wurde nicht gefunden.';

export type MaterialDialogRow = {
  key: string;
  /** A retry keeps this id unless the office changed the plan. */
  operationId: string;
  lineId: string | null;
  opened?: MaterialLineValues;
  lastPlan?: MaterialLineValues;
  itemId: string;
  locationId: string;
  stockIssue?: 'missing' | { retry: () => Promise<void> } | undefined;
  quantity: string;
  notes: string;
  takenQuantity: number;
  returnedQuantity: number;
};

export type MaterialDialogState = {
  mode: MaterialDialogMode;
  rows: MaterialDialogRow[];
  search: string;
  error: { message: string; quantityKey?: string | undefined; attempt?: number } | null;
  /** A take opened on a line hides the catalog until „Weiteres Material“ opens it. */
  catalogOpen: boolean;
};

/**
 * What the dialog shows beside its positions: the catalog, the notice that
 * the item is fixed, nothing until the worker asks for further material, or
 * nothing at all for a use, which books on its line alone. A return keeps its
 * item, and so does an edit once the position has bookings.
 */
export function materialDialogCatalog({
  mode,
  rows,
  catalogOpen,
}: MaterialDialogState): 'catalog' | 'locked' | 'collapsed' | 'single' {
  if (mode === 'use') return 'single';
  if (mode === 'return') return 'locked';
  if (mode === 'edit' && rows.some((row) => row.takenQuantity !== 0 || row.returnedQuantity !== 0)) {
    return 'locked';
  }
  if (mode === 'take' && rows.length > 0 && !catalogOpen) return 'collapsed';
  return 'catalog';
}

type MaterialEdit = Parameters<typeof updateJobMaterialLine>[0];
export type ValidatedMaterialRow = { row: MaterialDialogRow; quantity: number; edit?: MaterialEdit };

const NO_LOCATION_VALUE = '__no_location__';

const MODE_FAILURE_MESSAGES: Record<MaterialDialogMode, string> = {
  plan: 'Das Material konnte nicht geplant werden.',
  take: 'Die Entnahme konnte nicht gebucht werden.',
  use: 'Der Verbrauch konnte nicht gebucht werden.',
  return: 'Die Rückgabe konnte nicht gebucht werden.',
  edit: 'Die Materialposition konnte nicht geändert werden.',
};

export function getActionErrorMessage(error: string, mode: MaterialDialogMode): string {
  const messages: Record<string, string> = {
    item_required: 'Bitte wähle mindestens einen Artikel aus.',
    quantity_required: 'Bitte gib eine Menge größer als 0 ein.',
    location_required: 'Bitte wähle ein Lager mit Bestand aus.',
    stock_would_go_negative:
      'Der Bestand in diesem Lager reicht nicht aus. Wähle eine kleinere Menge oder ein anderes Lager.',
    return_exceeds_taken:
      'Du kannst nur zurücklegen, was für diese Position entnommen und noch nicht verbraucht oder zurückgelegt wurde.',
    material_unit_changed:
      'Die Einheit des Artikels wurde geändert, nachdem für diese Position schon Verbrauch erfasst wurde. Bitte das Büro, die Position zu prüfen.',
    use_exceeds_taken:
      'So viel ist nicht mehr offen. Verbrauchen kannst du nur, was entnommen und noch nicht verbraucht oder zurückgelegt wurde.',
    line_has_movements:
      'Der Artikel kann nicht mehr geändert werden, weil für diese Position bereits Entnahmen oder Rückgaben gebucht wurden.',
    item_not_found: 'Der ausgewählte Artikel wurde nicht gefunden.',
    location_not_found: 'Das ausgewählte Lager wurde nicht gefunden.',
    material_line_reserved:
      'Für diese Position ist Material reserviert. Gib die Reservierung zuerst frei oder verringere sie, dann ändere Artikel oder Menge.',
    material_line_ordered:
      'Diese Position stammt aus einer Bestellung beim Großhändler und behält ihren Artikel. Ändere die Menge oder storniere die Bestellung.',
    line_not_found: 'Die Materialposition wurde nicht gefunden.',
    line_changed:
      'Die Materialposition wurde inzwischen geändert. Schließe den Dialog, prüfe den Artikel und versuche es erneut.',
    material_idempotency_conflict:
      'Diese Buchung wurde schon mit anderen Angaben gespeichert. Schließe den Dialog und prüfe die Materialposition.',
    create_failed: 'Die Materialposition konnte nicht gespeichert werden.',
    update_failed: 'Die Materialposition konnte nicht aktualisiert werden.',
    delete_failed: 'Die Materialposition konnte nicht entfernt werden.',
    material_use_recorded:
      'Für diese Position wurde Material als verbraucht erfasst. Sie bleibt deshalb am Auftrag und kann nicht entfernt werden.',
  };

  return describeFailure(error, messages, MODE_FAILURE_MESSAGES[mode]);
}

export function matchesItemSearch(item: InventoryPickerOption, search: string): boolean {
  if (!search.trim()) return true;
  const query = normalizeSearchText(search);
  return [
    item.name,
    item.internalSku,
    item.categoryName,
    item.manufacturer,
    item.supplierName,
    item.supplierArticleNumber,
    item.primaryBarcode,
    INVENTORY_ITEM_TYPE_LABELS[item.itemType],
    ...item.stockByLocation.map((stock) => stock.locationName),
  ]
    .filter(Boolean)
    .some((value) => (value ? value.toLocaleLowerCase('de-DE').includes(query) : false));
}

export function getDefaultLocationId(
  item: InventoryPickerOption,
  locations: InventoryLocation[],
  mode: MaterialDialogMode,
  fallbackLocationId?: string | null,
): string {
  if (mode === 'take') {
    const options = getLocationOptions(item, locations, mode);
    return options.find((option) => option.value === fallbackLocationId)?.value ?? options[0]?.value ?? '';
  }
  return fallbackLocationId || item.stockByLocation[0]?.locationId || locations[0]?.id || '';
}

export function getLocationOptions(
  item: InventoryPickerOption | undefined,
  locations: InventoryLocation[],
  mode: MaterialDialogMode,
): Array<{ value: string; label: string }> {
  if (!item) return [];
  const stockLocations = item.stockByLocation
    .filter((stock) => mode !== 'take' || stock.quantityOnHand > 0)
    .map((stock) => ({
      value: stock.locationId,
      label: `${stock.locationName} · ${formatInventoryQuantity(stock.quantityOnHand, item.unit)}`,
    }));
  if (mode === 'take' || ((mode === 'plan' || mode === 'edit') && stockLocations.length))
    return stockLocations;
  return locations.map((location) => ({ value: location.id, label: location.name }));
}

export function buildDialogRow(
  item: InventoryPickerOption,
  locations: InventoryLocation[],
  mode: MaterialDialogMode,
  line?: JobMaterialLine,
): MaterialDialogRow {
  const defaultQuantity =
    mode === 'plan' || mode === 'edit' ? line?.plannedQuantity || 1 : proposedMaterialQuantity(mode, line);

  return {
    key: line?.id ?? `${item.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    operationId: crypto.randomUUID(),
    lineId: line?.id ?? null,
    ...(mode === 'edit' && line
      ? {
          opened: {
            itemId: line.itemId,
            preferredLocationId: line.preferredLocationId,
            plannedQuantity: line.plannedQuantity,
            notes: line.notes,
          },
        }
      : {}),
    itemId: item.id,
    locationId: getDefaultLocationId(item, locations, mode, line?.preferredLocationId),
    quantity: formatDecimalDe(defaultQuantity, 3),
    notes: line?.notes ?? '',
    takenQuantity: line?.takenQuantity ?? 0,
    returnedQuantity: line?.returnedQuantity ?? 0,
  };
}

export function itemFromLine(line: JobMaterialLine): InventoryPickerOption {
  return {
    id: line.itemId,
    itemType: line.itemType,
    name: line.itemName,
    unit: line.unit,
    internalSku: null,
    manufacturer: null,
    supplierName: null,
    supplierArticleNumber: null,
    primaryBarcode: null,
    categoryName: line.categoryName,
    isBillable: line.isBillable,
    availableQuantity: line.availableQuantity,
    stockByLocation: [],
  };
}

const MATERIAL_DIALOG_COPY: Record<MaterialDialogMode, { title: string; description: string }> = {
  plan: {
    title: 'Material planen',
    description: 'Geplante Mengen beschreiben den Bedarf. Der Lagerbestand bleibt unverändert.',
  },
  take: {
    title: 'Entnahme buchen',
    description: 'Diese Buchung zieht die gewählte Menge aus dem ausgewählten Lager ab.',
  },
  use: {
    title: 'Verbrauch buchen',
    description:
      'Halte fest, was du beim Auftrag verbaut hast. Der Lagerbestand bleibt gleich, denn das Material ist schon entnommen.',
  },
  return: {
    title: 'Material zurücklegen',
    description: 'Diese Buchung legt Material zurück und erhöht den Lagerbestand.',
  },
  edit: {
    title: 'Materialposition bearbeiten',
    description: 'Ändere Artikel, Lager, Menge oder Notiz der geplanten Position.',
  },
};

/** The dialog's heading and explanation for a mode. */
export function getMaterialDialogCopy(mode: MaterialDialogMode): { title: string; description: string } {
  return MATERIAL_DIALOG_COPY[mode];
}

/**
 * Adds a picked item to the dialog rows: a single-row mode swaps the item,
 * an item that is already listed gains one unit, a new item gets its own row.
 */
export function addItemToDialogRows(
  rows: MaterialDialogRow[],
  item: InventoryPickerOption,
  context: { locations: InventoryLocation[]; mode: MaterialDialogMode; canAddMultiple: boolean },
): MaterialDialogRow[] {
  const { locations, mode, canAddMultiple } = context;
  const existing = rows[0];
  if (!canAddMultiple && existing) {
    return [
      {
        ...existing,
        itemId: item.id,
        locationId: getDefaultLocationId(item, locations, mode),
      },
    ];
  }

  if (rows.some((row) => row.itemId === item.id)) {
    return rows.map((row) =>
      row.itemId === item.id
        ? {
            ...row,
            quantity: formatDecimalDe(parseDecimalInput(row.quantity) + 1, 3),
          }
        : row,
    );
  }

  return [...rows, buildDialogRow(item, locations, mode)];
}

export function preferredMaterialLocation(row: MaterialDialogRow): string | null {
  return row.locationId && row.locationId !== NO_LOCATION_VALUE ? row.locationId : null;
}

// A repeated source returns the original line even if its values differ.
function prepareMaterialPlan(
  row: MaterialDialogRow,
  entered: number,
  replacementId: string,
): ValidatedMaterialRow {
  const previous = row.lastPlan;
  const quantity = toStoredQuantity(entered);
  const lastPlan = {
    itemId: row.itemId,
    preferredLocationId: preferredMaterialLocation(row),
    plannedQuantity: quantity,
    notes: row.notes.trim() || null,
  };
  const changed =
    previous &&
    (previous.itemId !== lastPlan.itemId ||
      previous.preferredLocationId !== lastPlan.preferredLocationId ||
      previous.plannedQuantity !== lastPlan.plannedQuantity ||
      previous.notes !== lastPlan.notes);
  return { row: { ...row, lastPlan, operationId: changed ? replacementId : row.operationId }, quantity };
}

function materialLineEdit(row: MaterialDialogRow, entered: number): MaterialEdit | null {
  const { opened, lineId } = row;
  if (!opened || !lineId) return null;
  // The save keeps three decimals and trims the note, so neither difference is a change.
  const quantity = Math.round(entered * 1000) / 1000;
  const edit: MaterialEdit = { lineId, expected: {} };
  const location = preferredMaterialLocation(row);
  if (row.itemId !== opened.itemId) {
    edit.itemId = row.itemId;
    edit.expected.itemId = opened.itemId;
  }
  if (location !== opened.preferredLocationId) {
    edit.preferredLocationId = location;
    edit.expected.preferredLocationId = opened.preferredLocationId;
  }
  if (quantity !== opened.plannedQuantity) {
    edit.plannedQuantity = quantity;
    edit.expected.plannedQuantity = opened.plannedQuantity;
  }
  const openedNotes = opened.notes ?? '';
  if (row.notes !== openedNotes && row.notes.trim() !== openedNotes) {
    edit.notes = row.notes;
    edit.expected.notes = opened.notes;
  }
  return edit;
}

/** A refresh may have changed any field the edit leaves alone. */
export function materialEditEcho(
  line: JobMaterialLine,
  edit: MaterialEdit,
  items: InventoryPickerOption[],
  locations: InventoryLocation[],
): JobMaterialLine | null {
  const item =
    edit.itemId === undefined ? itemFromLine(line) : items.find((entry) => entry.id === edit.itemId);
  if (!item) return null;
  const edited = applyMaterialLinePlan(line, {
    item,
    preferredLocationId:
      edit.preferredLocationId === undefined ? line.preferredLocationId : edit.preferredLocationId,
    preferredLocationName:
      edit.preferredLocationId === undefined
        ? line.preferredLocationName
        : (locations.find((entry) => entry.id === edit.preferredLocationId)?.name ?? null),
    plannedQuantity: edit.plannedQuantity ?? line.plannedQuantity,
    notes: edit.notes ?? '',
  });
  // The billing decision belongs to the line even when the new article has a different default.
  edited.isBillable = line.isBillable;
  if (edit.notes === undefined) edited.notes = line.notes;
  return edited;
}

/** Checks the dialog rows before booking; the first failing rule names the error code. */
export function validateDialogRows(
  dialog: MaterialDialogState,
): { ok: true; rows: ValidatedMaterialRow[] } | { ok: false; error: string; quantityKey?: string } {
  if (dialog.rows.length === 0) return { ok: false, error: 'item_required' };

  const validatedRows: ValidatedMaterialRow[] = [];
  for (const row of dialog.rows) {
    const quantity = parseDecimalInput(row.quantity);
    if (!row.itemId) return { ok: false, error: 'item_required' };
    if (quantity <= 0) return { ok: false, error: 'quantity_required', quantityKey: row.key };
    if ((dialog.mode === 'take' || dialog.mode === 'return') && !row.locationId) {
      return { ok: false, error: 'location_required' };
    }

    if (dialog.mode === 'edit') {
      const edit = materialLineEdit(row, quantity);
      if (!edit) return { ok: false, error: 'line_not_found' };
      if (Object.keys(edit.expected).length) validatedRows.push({ row, quantity, edit });
    } else if (dialog.mode === 'plan') {
      validatedRows.push(
        prepareMaterialPlan(row, quantity, row.lastPlan ? crypto.randomUUID() : row.operationId),
      );
    } else {
      validatedRows.push({ row, quantity });
    }
  }
  return { ok: true, rows: validatedRows };
}
