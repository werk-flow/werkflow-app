'use client';

import { useMemo } from 'react';
import { Plus } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Label } from '@/components/ui/label';
import { SectionError } from '@/components/ui/section-error';
import type { ReadFailure } from '@/hooks/use-client-read';
import type { InventoryLocation, InventoryPickerOption } from '@/lib/inventory/types';
import { INVENTORY_PICKER_PAGE_SIZE } from '@/lib/inventory/types';
import { cn } from '@/lib/utils';
import {
  addItemToDialogRows,
  getLocationOptions,
  getMaterialDialogCopy,
  materialDialogCatalog,
  matchesItemSearch,
  type MaterialDialogMode,
  type MaterialDialogRow,
  type MaterialDialogState,
} from './job-material-dialog-model';
import { MaterialDialogRowCard } from './job-material-dialog-row';
import { MaterialItemPicker } from './job-material-item-picker';
import type { SupplierCatalogSource } from './use-supplier-catalog-search';

const SUBMIT_LABELS: Record<MaterialDialogMode, string> = {
  plan: 'Speichern',
  take: 'Entnahme buchen',
  use: 'Verbrauch buchen',
  return: 'Zurücklegen',
  edit: 'Speichern',
};

type MaterialSelectionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dialog: MaterialDialogState;
  setDialog: (dialog: MaterialDialogState) => void;
  items: InventoryPickerOption[];
  locations: InventoryLocation[];
  /** The catalog read of the page failed; the dialog keeps what it knows and retries. */
  catalogFailure: ReadFailure | null;
  isSaving: boolean;
  canReportShortage: boolean;
  /** The office sees supplier details; a field worker never does. */
  isAdminOrManager: boolean;
  isSearching: boolean;
  searchFailed: boolean;
  onRetrySearch: () => void;
  /** The office's wholesaler catalogs below the own articles; null for a field worker. */
  supplierCatalog?: SupplierCatalogSource | null | undefined;
  onSave: () => void;
};

/** The changes the dialog makes to its open state; each clears the shown error. */
function materialDialogEditor(
  currentDialog: MaterialDialogState,
  setDialog: MaterialSelectionDialogProps['setDialog'],
  {
    locations,
    mode,
    canAddMultiple,
  }: { locations: InventoryLocation[]; mode: MaterialDialogMode; canAddMultiple: boolean },
) {
  function patchDialog(patch: Partial<MaterialDialogState>) {
    setDialog({ ...currentDialog, ...patch });
  }

  function addItem(item: InventoryPickerOption) {
    patchDialog({
      rows: addItemToDialogRows(currentDialog.rows, item, { locations, mode, canAddMultiple }),
      error: null,
    });
  }

  function updateRow(key: string, patch: Partial<MaterialDialogRow>) {
    patchDialog({
      rows: currentDialog.rows.map((row) => (row.key === key ? { ...row, ...patch } : row)),
      error: null,
    });
  }

  function removeRow(key: string) {
    patchDialog({
      rows: currentDialog.rows.filter((row) => row.key !== key),
      error: null,
    });
  }

  return { patchDialog, addItem, updateRow, removeRow };
}

function LockedItemNotice() {
  return (
    <div className="rounded-md border border-dashed bg-panel px-4 py-6 text-sm text-muted-foreground">
      Der Artikel kann nicht mehr geändert werden, weil für diese Position bereits Entnahmen oder Rückgaben
      gebucht wurden.
    </div>
  );
}

type MaterialDialogEditor = ReturnType<typeof materialDialogEditor>;

/** The catalog column: the search over the loaded page and the items it matches. */
function MaterialCatalogColumn({
  dialog,
  items,
  catalogFailed,
  showSupplier,
  isSearching,
  searchFailed,
  onRetrySearch,
  supplierCatalog,
  editor,
}: Pick<
  MaterialSelectionDialogProps,
  'items' | 'isSearching' | 'searchFailed' | 'onRetrySearch' | 'supplierCatalog'
> & {
  dialog: MaterialDialogState;
  catalogFailed: boolean;
  showSupplier: boolean;
  editor: MaterialDialogEditor;
}) {
  const matchingItems = useMemo(
    () => items.filter((item) => matchesItemSearch(item, dialog.search)),
    [dialog.search, items],
  );
  return (
    <MaterialItemPicker
      mode={dialog.mode}
      showSupplier={showSupplier}
      search={dialog.search}
      onSearchChange={(search) => editor.patchDialog({ search })}
      filteredItems={matchingItems.slice(0, INVENTORY_PICKER_PAGE_SIZE)}
      // A full page means the catalog may hold more than the list shows.
      hasMoreItems={matchingItems.length >= INVENTORY_PICKER_PAGE_SIZE}
      isSearching={isSearching}
      catalogFailed={catalogFailed}
      searchFailed={searchFailed}
      onRetrySearch={onRetrySearch}
      onAdd={editor.addItem}
      supplierCatalog={supplierCatalog ?? null}
    />
  );
}

/** Cancel, and the submit named by what it books. */
function MaterialDialogFooter({
  mode,
  isSaving,
  canSubmit,
  onCancel,
}: {
  mode: MaterialDialogMode;
  isSaving: boolean;
  canSubmit: boolean;
  onCancel: () => void;
}) {
  return (
    <DialogFooter>
      <Button type="button" variant="outline" onClick={onCancel} disabled={isSaving}>
        Abbrechen
      </Button>
      {canSubmit && (
        <Button pending={isSaving} type="submit" disabled={isSaving}>
          {SUBMIT_LABELS[mode]}
        </Button>
      )}
    </DialogFooter>
  );
}

/** Opens the catalog in a take that started on one line. */
function FurtherMaterialButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" variant="outline" className="justify-self-start" onClick={onClick}>
      <Plus className="size-4" />
      Weiteres Material
    </Button>
  );
}

/** A stock update can remove the chosen Lager while the dialog is open. Ask for a new choice. */
function materialPositions(
  dialog: MaterialDialogState,
  items: InventoryPickerOption[],
  locations: InventoryLocation[],
) {
  return dialog.rows.map((row) => {
    const item = items.find((entry) => entry.id === row.itemId);
    const locationOptions = getLocationOptions(item, locations, dialog.mode);
    const expired = dialog.mode === 'take' && !locationOptions.some(({ value }) => value === row.locationId);
    return { row: expired ? { ...row, locationId: '' } : row, item, locationOptions };
  });
}

export function MaterialSelectionDialog(props: MaterialSelectionDialogProps) {
  const { title, description } = getMaterialDialogCopy(props.dialog.mode);
  const catalog = materialDialogCatalog(props.dialog);
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange} pending={props.isSaving}>
      <DialogContent size={catalog === 'collapsed' || catalog === 'single' ? 'lg' : '4xl'}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <MaterialSelectionForm {...props} catalog={catalog} />
      </DialogContent>
    </Dialog>
  );
}

// The portal keeps the rows during the exit animation and stops formatting stock once it closes.
function MaterialSelectionForm(
  props: MaterialSelectionDialogProps & { catalog: ReturnType<typeof materialDialogCatalog> },
) {
  const { dialog, setDialog, items, locations, catalogFailure, isSaving, catalog } = props;
  const { mode } = dialog;
  // A use books on the line itself and picks nothing from the catalog.
  const pickerFailure = mode === 'use' ? null : catalogFailure;
  const canAddMultiple = mode === 'plan' || mode === 'take';
  const positions = materialPositions(dialog, items, locations);
  const canSubmit = mode !== 'take' || positions.every(({ row }) => row.locationId);
  const twoColumns = catalog === 'catalog' || catalog === 'locked';
  const fullWidth = cn(twoColumns && 'lg:col-span-2');
  const editor = materialDialogEditor(dialog, setDialog, { locations, mode, canAddMultiple });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) props.onSave();
      }}
      noValidate
      className="flex min-h-0 flex-1 flex-col"
    >
      <DialogBody
        // The save sends the rows as they were; an edit made meanwhile would be lost.
        inert={!props.open || isSaving}
        className={cn(
          'grid grid-cols-1 gap-5 py-1',
          twoColumns && 'lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.9fr)]',
        )}
      >
        {pickerFailure && <SectionError failure={pickerFailure} className={fullWidth} />}
        {catalog === 'catalog' && (
          <MaterialCatalogColumn
            {...props}
            dialog={dialog}
            catalogFailed={catalogFailure !== null}
            showSupplier={props.isAdminOrManager}
            editor={editor}
          />
        )}
        {catalog === 'locked' && <LockedItemNotice />}

        <SelectedMaterialPositions
          positions={positions}
          error={isSaving ? null : dialog.error}
          canReportShortage={props.canReportShortage}
          mode={mode}
          canRemove={
            (canAddMultiple || mode === 'edit') &&
            (dialog.rows.length > 1 || (!canSubmit && catalog === 'catalog'))
          }
          onUpdateRow={editor.updateRow}
          onRemoveRow={editor.removeRow}
        />

        {catalog === 'collapsed' && (
          <FurtherMaterialButton onClick={() => editor.patchDialog({ catalogOpen: true })} />
        )}
        <ErrorText key={dialog.error?.attempt} className={fullWidth}>
          {!dialog.error?.quantityKey && dialog.error?.message}
        </ErrorText>
      </DialogBody>

      <MaterialDialogFooter
        canSubmit={canSubmit}
        mode={mode}
        isSaving={isSaving}
        onCancel={() => props.onOpenChange(false)}
      />
    </form>
  );
}

/** The right column of the material dialog: the positions picked so far. */
function SelectedMaterialPositions({
  positions,
  error,
  canReportShortage,
  mode,
  canRemove,
  onUpdateRow,
  onRemoveRow,
}: {
  positions: ReturnType<typeof materialPositions>;
  error: MaterialDialogState['error'];
  canReportShortage: boolean;
  mode: MaterialDialogMode;
  canRemove: boolean;
  onUpdateRow: (key: string, patch: Partial<MaterialDialogRow>) => void;
  onRemoveRow: (key: string) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <Label>Ausgewählte Positionen</Label>
        <Badge variant="secondary">{positions.length}</Badge>
      </div>
      {positions.length === 0 ? (
        <div className="rounded-md border border-dashed px-3 py-8 text-center text-sm text-muted-foreground">
          Wähle links einen oder mehrere Artikel aus.
        </div>
      ) : (
        <div className="space-y-3">
          {positions.map(({ row, item, locationOptions }) => (
            <MaterialDialogRowCard
              key={row.key}
              quantityError={error?.quantityKey === row.key ? error : null}
              canReportShortage={canReportShortage}
              row={row}
              item={item}
              locationOptions={locationOptions}
              mode={mode}
              canRemove={canRemove}
              onChange={(patch) => onUpdateRow(row.key, patch)}
              onRemove={() => onRemoveRow(row.key)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
