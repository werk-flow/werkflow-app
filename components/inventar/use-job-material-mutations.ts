'use client';

import type { Dispatch, SetStateAction } from 'react';

import { useBanner } from '@/components/ui/banner';
import type { useBusyIds } from '@/hooks/use-busy-id';
import type { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useServerAction } from '@/hooks/use-server-action';
import { ownWrites } from '@/lib/realtime/own-writes';
import type { ActionResult } from '@/lib/action-result';
import {
  createJobMaterialLine,
  createProjectMaterialLine,
  deleteJobMaterialLine,
  returnJobMaterial,
  takeJobMaterial,
  takeProjectMaterial,
  updateJobMaterialLine,
} from '@/lib/inventory/actions';
import { recordJobMaterialUse } from '@/lib/inventory/material-use-actions';
import { buildPlannedMaterialLineDraft, type MaterialLinePlan } from '@/lib/inventory/material-line-echo';
import type { InventoryLocation, InventoryPickerOption, JobMaterialLine } from '@/lib/inventory/types';
import {
  getActionErrorMessage,
  materialEditEcho,
  preferredMaterialLocation,
  validateDialogRows,
  type MaterialDialogMode,
  type MaterialDialogRow,
  type MaterialDialogState,
  type ValidatedMaterialRow,
} from './job-material-dialog-model';

type MaterialBookingResult = ActionResult<{ lineId?: string }>;

type MaterialContext = {
  jobId: string | undefined;
  projectId: string | undefined;
};

type OptimisticMaterialLines = ReturnType<typeof useOptimisticList<JobMaterialLine>>;
/** The booked line ids of a dialog save, and the mark taken before its first booking. */
type SavedLines = { lineIds: string[]; since: number };

/** Books one dialog row with the action its mode and context call for. */
async function bookMaterialRow(
  mode: MaterialDialogMode,
  { row, quantity, edit }: ValidatedMaterialRow,
  { jobId, projectId }: MaterialContext,
): Promise<MaterialBookingResult> {
  if (edit) return updateJobMaterialLine(edit);
  const preferredLocationId = preferredMaterialLocation(row);

  return mode === 'plan' && jobId
    ? await ownWrites.track(
        createJobMaterialLine({
          operationId: row.operationId,
          jobId,
          itemId: row.itemId,
          preferredLocationId,
          plannedQuantity: quantity,
          notes: row.notes,
        }),
        { table: 'job_material_lines', jobId, itemId: row.itemId },
      )
    : mode === 'plan' && projectId
      ? await createProjectMaterialLine({
          operationId: row.operationId,
          projectId,
          itemId: row.itemId,
          preferredLocationId,
          plannedQuantity: quantity,
          notes: row.notes,
        })
      : mode === 'take' && jobId
        ? await takeJobMaterial({
            operationId: row.operationId,
            jobId,
            lineId: row.lineId,
            itemId: row.itemId,
            locationId: row.locationId,
            quantity,
            reason: row.notes,
          })
        : mode === 'take' && projectId
          ? await takeProjectMaterial({
              operationId: row.operationId,
              projectId,
              lineId: row.lineId,
              itemId: row.itemId,
              locationId: row.locationId,
              quantity,
              reason: row.notes,
            })
          : mode === 'use'
            ? await recordJobMaterialUse({
                operationId: row.operationId,
                lineId: row.lineId ?? '',
                quantity,
                note: row.notes,
              })
            : mode === 'return'
              ? await returnJobMaterial({
                  operationId: row.operationId,
                  lineId: row.lineId ?? '',
                  locationId: row.locationId,
                  quantity,
                  reason: row.notes,
                })
              : { success: false, error: 'invalid_input' };
}

/** Shows a planned or edited row in the list before its write resolves. */
function showPlanEcho(
  { row, quantity: plannedQuantity, edit }: ValidatedMaterialRow,
  {
    lines,
    pickerItems,
    pickerLocations,
    jobId,
    projectId,
  }: MaterialContext & {
    lines: OptimisticMaterialLines;
    pickerItems: InventoryPickerOption[];
    pickerLocations: InventoryLocation[];
  },
): JobMaterialLine | null {
  if (edit) {
    const line = lines.items.find((entry) => entry.item.id === edit.lineId)?.item;
    if (!line) return null;
    const edited = materialEditEcho(line, edit, pickerItems, pickerLocations);
    if (edited) lines.update(line.id, edited);
    return edited;
  }
  const item = pickerItems.find((entry) => entry.id === row.itemId);
  if (!item) return null;
  const preferredLocationId = preferredMaterialLocation(row);
  const plan: MaterialLinePlan = {
    item,
    preferredLocationId,
    preferredLocationName:
      pickerLocations.find((location) => location.id === preferredLocationId)?.name ?? null,
    plannedQuantity,
    notes: row.notes,
  };
  const draft = buildPlannedMaterialLineDraft(
    { id: `pending-${row.key}`, jobId: jobId ?? null, projectId: projectId ?? null },
    plan,
  );
  lines.insert(draft.id, draft);
  return draft;
}

/** Shows a line's new used quantity before its write resolves. */
function showUseEcho(
  row: MaterialDialogRow,
  quantity: number,
  lines: OptimisticMaterialLines,
): JobMaterialLine | null {
  const line = lines.items.find((entry) => entry.item.id === row.lineId)?.item;
  if (!line) return null;
  const used = { ...line, usedQuantity: line.usedQuantity + quantity };
  lines.update(line.id, used);
  return used;
}

const QUANTITY_ERRORS = [
  'stock_would_go_negative',
  'quantity_required',
  'use_exceeds_taken',
  'return_exceeds_taken',
];

/** What a dialog save touches besides the bookings: the dialog, the list echo and the banner. */
type DialogSaveContext = MaterialContext & {
  markLines: () => number;
  setDialog: Dispatch<SetStateAction<MaterialDialogState | null>>;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  lines: OptimisticMaterialLines;
  pickerItems: InventoryPickerOption[];
  pickerLocations: InventoryLocation[];
};

/**
 * Validates and books the dialog's rows in order. Resolves with the booked
 * line ids on success, null on refusal or when an edit changed nothing.
 */
async function saveDialogRows(
  dialog: MaterialDialogState,
  {
    markLines,
    setDialog,
    showBanner,
    lines,
    pickerItems,
    pickerLocations,
    jobId,
    projectId,
  }: DialogSaveContext,
): Promise<SavedLines | null> {
  const since = markLines();
  const validation = validateDialogRows(dialog);
  if (!validation.ok) {
    setDialog({
      ...dialog,
      error: {
        message: getActionErrorMessage(validation.error, dialog.mode),
        quantityKey: validation.quantityKey,
        // React batches a local refusal with clearing the previous error. Remount the alert even on a repeat.
        attempt: (dialog.error?.attempt ?? 0) + 1,
      },
    });
    return null;
  }

  const validatedRows = validation.rows;
  if (validatedRows.length === 0) {
    setDialog(null);
    return null;
  }
  const { mode } = dialog;

  // A plan, its edit and a use move no stock, so the dialog closes and the
  // lines show the outcome in the first frame; a refusal takes it back.
  const echoContext = { lines, pickerItems, pickerLocations, jobId, projectId };
  // An unchanged retry may repeat a plan that is saved and already listed, so the
  // dialog waits for the answer instead of showing the line a second time.
  const [first] = dialog.rows;
  const repeatsPlan = Boolean(first?.lastPlan) && first?.operationId === validatedRows[0]?.row.operationId;
  const echoes =
    (mode === 'plan' && !repeatsPlan) || mode === 'edit'
      ? validatedRows.map((entry) => showPlanEcho(entry, echoContext))
      : mode === 'use'
        ? validatedRows.map(({ row, quantity }) => showUseEcho(row, quantity, lines))
        : [];
  if (echoes.length > 0) setDialog(null);

  for (const [rowIndex, entry] of validatedRows.entries()) {
    let result: MaterialBookingResult;
    try {
      result = await bookMaterialRow(mode, entry, { jobId, projectId });
    } catch {
      result = { success: false, error: 'unexpected_error' };
    }

    if (!result.success) {
      // The refused row and the rows behind it leave the list and come
      // back in the dialog with the reason; saved rows stay.
      const rows =
        mode === 'plan' ? [entry.row, ...dialog.rows.slice(rowIndex + 1)] : dialog.rows.slice(rowIndex);
      const quantityKey = QUANTITY_ERRORS.includes(result.error) ? entry.row.key : undefined;
      lines.revert(
        echoes.slice(rowIndex).flatMap((echo) => (echo ? [echo.id] : [])),
        getActionErrorMessage(result.error, mode),
        (message) => setDialog({ ...dialog, rows, error: { message, quantityKey } }),
      );
      return rowIndex > 0 ? { lineIds: [], since } : null;
    }
    const echo = echoes[rowIndex];
    if (echo && mode === 'plan' && result.lineId) {
      lines.commit(echo.id, { ...echo, id: result.lineId });
    }
  }

  setDialog(null);
  showBanner({
    variant: 'success',
    message:
      dialog.mode === 'take'
        ? 'Die Entnahme wurde gebucht.'
        : dialog.mode === 'use'
          ? 'Der Verbrauch wurde gebucht.'
          : dialog.mode === 'return'
            ? 'Das Material wurde zurückgelegt.'
            : 'Die Materialplanung wurde gespeichert.',
  });
  return { lineIds: dialog.rows.flatMap((row) => (row.lineId ? [row.lineId] : [])), since };
}

type JobMaterialMutationsOptions = MaterialContext & {
  dialog: MaterialDialogState | null;
  setDialog: Dispatch<SetStateAction<MaterialDialogState | null>>;
  lines: OptimisticMaterialLines;
  busyLines: ReturnType<typeof useBusyIds<string>>;
  /** Resolves when the authoritative lines landed, counting from `since` (`markLines`). */
  readFreshLines: (since?: number) => Promise<void>;
  /** Marks the lines seen so far, before a save of several bookings. */
  markLines: () => number;
  pickerItems: InventoryPickerOption[];
  pickerLocations: InventoryLocation[];
};

type JobMaterialMutations = {
  handleDialogSave: () => void;
  handleDelete: (lineId: string) => void;
  isSaving: boolean;
  isSettling: boolean;
};

/**
 * Saving the material dialog and removing a line. A plan or its edit shows at
 * once; a booking waits for the server and then marks the booked lines until
 * the fresh lines are on screen.
 */
export function useJobMaterialMutations({
  dialog,
  setDialog,
  lines,
  busyLines,
  readFreshLines,
  markLines,
  pickerItems,
  pickerLocations,
  jobId,
  projectId,
}: JobMaterialMutationsOptions): JobMaterialMutations {
  const { showBanner } = useBanner();
  // The dialog save: `isSaving` drives the dialog's button spinner; after the
  // dialog closes, the booked lines (or the section header, when new lines
  // were planned) stay marked until the fresh lines are on screen.
  const {
    run: runDialogSave,
    isPending: isSaving,
    isSettling,
  } = useServerAction(async (task: () => Promise<SavedLines | null>) => task(), {
    settle: async (saved) => {
      if (!saved) return;
      const savedLineIds = saved.lineIds;
      // The fresh lines are the authority; an edit echo must not outlive them.
      for (const lineId of savedLineIds) lines.settle(lineId);
      // Each booking renders the route in its own response, so an earlier
      // row's render can land before this wait starts.
      const read = readFreshLines(saved.since);
      for (const lineId of savedLineIds) void busyLines.run(lineId, () => read);
      await read;
    },
  });

  function handleDialogSave() {
    if (!dialog) return;

    setDialog({ ...dialog, error: null });
    // Resolves with the booked line ids on success (the settle read marks
    // them), null when there is nothing to refresh.
    void runDialogSave(() =>
      saveDialogRows(dialog, {
        markLines,
        setDialog,
        showBanner,
        lines,
        pickerItems,
        pickerLocations,
        jobId,
        projectId,
      }),
    ).catch(() => {
      const message = getActionErrorMessage('unexpected_error', dialog.mode);
      setDialog((current) => current && { ...current, error: { message } });
    });
  }

  function handleDelete(lineId: string) {
    // The line leaves at once and comes back with the reason when refused.
    lines.remove(lineId);
    void (async () => {
      const result = await deleteJobMaterialLine(lineId).catch(() => null);
      if (!result?.success) {
        lines.revert(lineId, getActionErrorMessage(result?.error ?? 'delete_failed', 'edit'), (message) =>
          showBanner({ variant: 'error', message }),
        );
        return;
      }
      showBanner({
        variant: 'success',
        message: 'Die Materialposition wurde entfernt.',
      });
      await readFreshLines();
    })();
  }

  return { handleDialogSave, handleDelete, isSaving, isSettling };
}
