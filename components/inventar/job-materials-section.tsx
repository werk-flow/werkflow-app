'use client';

import { useState, type ComponentProps, type ReactElement } from 'react';

import { InlinePending } from '@/components/ui/inline-pending';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { StaleRegion } from '@/components/shared/stale-region';
import { useBusyIds } from '@/hooks/use-busy-id';
import type { ReadFailure } from '@/hooks/use-client-read';
import { useLiveView, type LiveViewResult } from '@/hooks/use-live-view';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { JOB_MATERIAL_LINE_PLACEMENT } from './list-placements';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { readInBackground } from '@/lib/data/background-read-client';
import type { IdsWaitingBasketLink } from '@/lib/ids/basket-schemas';
import { setJobMaterialReservation } from '@/lib/inventory/reservation-actions';
import type {
  InventoryLocation,
  InventoryPickerOption,
  JobMaterialLine,
  ProjectMaterialSummary,
} from '@/lib/inventory/types';
import { fieldMaterialLine } from './job-material-line-row';
import { jobMaterialsHeader } from './job-materials-header';
import { lazyMaterialReservationDialog } from './lazy-material-reservation-dialog';
import { lazyMaterialSelectionDialog } from './lazy-material-selection-dialog';
import { materialLineCount } from './material-line-count';
import type { officeMaterialLine } from './office-material-line';
import type { InheritedJobMaterialGroups, ProjectMaterialTotals } from './project-material-sections';
import { useJobMaterialDialog } from './use-job-material-dialog';
import { useJobMaterialMutations } from './use-job-material-mutations';

/** What only the office's section renders. */
type OfficeMaterialParts = {
  materialLine: typeof officeMaterialLine;
  JobGroups: typeof InheritedJobMaterialGroups;
  ProjectTotals: typeof ProjectMaterialTotals;
};

export type JobMaterialsSectionProps = {
  jobId?: string;
  projectId?: string;
  initialLines: JobMaterialLine[];
  inventoryItems: InventoryPickerOption[];
  locations: InventoryLocation[];
  /** The office's catalog read failed; the dialogs that pick from it say so and retry. */
  catalogFailure?: ReadFailure | null;
  /**
   * Passed by `OfficeMaterialsSection` alone. Its parts come from outside, so a field worker's page, which
   * imports this section, does not download them (`lab.field.cold-start`).
   */
  office?: OfficeMaterialParts;
  inheritedJobGroups?: ProjectMaterialSummary['jobGroups'];
  totals?: ProjectMaterialSummary['totals'];
  readOnly?: boolean;
  /** Cancelled work takes no order. A project may still release its own holds. */
  workCancelled?: boolean;
  /** Received IDS baskets for this work, waiting for the office's takeover. */
  waitingIdsBaskets?: readonly IdsWaitingBasketLink[] | undefined;
};

const getLineId = (line: JobMaterialLine) => line.id;

/**
 * The lines the section shows, with the optimistic overlay, the busy marks,
 * the read a booking waits for, and the dialog save and line removal.
 */
function useJobMaterialLines({
  jobId,
  projectId,
  initialLines,
  isAdminOrManager,
  materialDialog,
}: {
  jobId: string | undefined;
  projectId: string | undefined;
  initialLines: JobMaterialLine[];
  isAdminOrManager: boolean;
  materialDialog: ReturnType<typeof useJobMaterialDialog>;
}) {
  // Field workers cannot router.refresh their way to fresh lines, so their
  // view refetches; managers keep the server-rendered props.
  const fieldView = useLiveView<JobMaterialLine[]>({
    tables: ['job_material_lines', 'inventory_movements', 'inventory_stock_levels', 'job_equipment_signals'],
    read: async ({ signal }): Promise<LiveViewResult<JobMaterialLine[]>> => {
      if (!jobId) return { ok: false };
      const result = await readInBackground('job-material-lines', { jobId }, signal);
      return result.success ? { ok: true, data: result.lines } : { ok: false };
    },
    initialData: initialLines,
    enabled: !isAdminOrManager && Boolean(jobId),
    resetKey: jobId ?? null,
  });
  // Planning, editing and removing show at once; the overlay expires when
  // the refreshed lines carry the change and rolls back when it is refused.
  const lines = useOptimisticList({
    items: isAdminOrManager ? initialLines : (fieldView.data ?? initialLines),
    getId: getLineId,
    placement: JOB_MATERIAL_LINE_PLACEMENT,
  });

  // The authoritative read after a booking: managers wait for the route
  // props that the booking's Server Action renders into its response (it
  // revalidates the Auftrag pages), field workers for the live view's own read.
  const waitForLines = useSettleOnChange(initialLines);
  const busyLines = useBusyIds();
  function readFreshLines(since?: number): Promise<void> {
    if (!isAdminOrManager) return fieldView.refresh();
    return waitForLines(since);
  }
  const { handleDialogSave, handleDelete, isSaving, isSettling } = useJobMaterialMutations({
    dialog: materialDialog.dialog,
    setDialog: materialDialog.setDialog,
    lines,
    busyLines,
    readFreshLines,
    markLines: waitForLines.markChange,
    pickerItems: materialDialog.pickerItems,
    pickerLocations: materialDialog.pickerLocations,
    jobId,
    projectId,
  });
  // A saved reservation keeps its line marked until the refreshed lines show it.
  const reserve: typeof setJobMaterialReservation = async (input) => {
    const since = waitForLines.markChange();
    const result = await setJobMaterialReservation(input);
    if (result.success && result.status === 'saved') {
      void busyLines.run(input.lineId, () => readFreshLines(since));
    }
    return result;
  };
  return { fieldView, lines, busyLines, handleDialogSave, handleDelete, reserve, isSaving, isSettling };
}

/** The work the section's shop shortcut orders for. */
function shopTargetOf(
  jobId: string | undefined,
  projectId: string | undefined,
): ComponentProps<typeof jobMaterialsHeader>['shopTarget'] {
  if (jobId) return { kind: 'job', id: jobId };
  if (projectId) return { kind: 'project', id: projectId };
  return null;
}

export function JobMaterialsSection({
  jobId,
  projectId,
  initialLines,
  inventoryItems,
  locations,
  catalogFailure = null,
  office,
  inheritedJobGroups = [],
  totals = [],
  readOnly = false,
  workCancelled = false,
  waitingIdsBaskets,
}: JobMaterialsSectionProps): ReactElement {
  const isAdminOrManager = office !== undefined;
  const materialDialog = useJobMaterialDialog({
    jobId,
    isAdminOrManager,
    inventoryItems,
    locations,
    catalogFailed: catalogFailure !== null,
  });
  const isProjectContext = Boolean(projectId && !jobId);
  const { fieldView, lines, busyLines, handleDialogSave, handleDelete, reserve, isSaving, isSettling } =
    useJobMaterialLines({ jobId, projectId, initialLines, isAdminOrManager, materialDialog });

  return (
    <section aria-label="Material" className="min-w-0">
      {jobMaterialsHeader({
        shopTarget: workCancelled ? null : shopTargetOf(jobId, projectId),
        waitingIdsBaskets,
        isUpdating: isSettling && !busyLines.anyBusy,
        lineCount: materialLineCount(lines.items.length, inheritedJobGroups),
        totalCount: isProjectContext ? totals.length : 0,
        isAdminOrManager,
        readOnly,
        isPickerLoading: materialDialog.isPickerLoading,
        hasPickerItems: inventoryItems.length > 0 || catalogFailure !== null,
        onPlan: () => void materialDialog.openDialog('plan'),
        onTake: () => void materialDialog.openDialog('take'),
      })}

      <StaleRegion
        stale={fieldView.isStale}
        onRetry={fieldView.replace}
        notice="Der aktuelle Materialstand konnte nicht geladen werden. Die letzten bekannten Angaben bleiben sichtbar."
      >
        <JobMaterialLineList
          lines={lines}
          busyLines={busyLines}
          isProjectContext={isProjectContext}
          materialLine={office?.materialLine ?? fieldMaterialLine}
          locations={materialDialog.pickerLocations}
          catalogFailure={catalogFailure}
          readOnly={readOnly}
          openDialog={materialDialog.openDialog}
          onDelete={handleDelete}
          reserve={reserve}
          workCancelled={workCancelled}
        />
      </StaleRegion>

      {office && inheritedJobGroups.length > 0 && (
        <office.JobGroups groups={inheritedJobGroups} locations={locations} />
      )}

      {office && isProjectContext && totals.length > 0 && <office.ProjectTotals totals={totals} />}

      <ErrorText className="mt-3">{materialDialog.sectionError}</ErrorText>

      <SectionMaterialDialog
        canReportShortage={!readOnly && (!isProjectContext || (isAdminOrManager && !workCancelled))}
        materialDialog={materialDialog}
        catalogFailure={catalogFailure}
        isSaving={isSaving}
        isAdminOrManager={isAdminOrManager}
        onSave={handleDialogSave}
      />
    </section>
  );
}

/** The dialog that plans, takes, returns or edits, on the section's own picker. */
function SectionMaterialDialog({
  materialDialog,
  ...props
}: { materialDialog: ReturnType<typeof useJobMaterialDialog> } & Pick<
  ComponentProps<typeof lazyMaterialSelectionDialog.Dialog>,
  'catalogFailure' | 'isSaving' | 'isAdminOrManager' | 'onSave' | 'canReportShortage'
>) {
  const { dialog, setDialog } = materialDialog;
  // Clearing the draft closes the dialog. Keep its last rows through the exit animation.
  const [last, setLast] = useState(dialog);
  if (dialog && last !== dialog) setLast(dialog);
  const shown = dialog ?? last;
  if (!shown) return null;
  return (
    <lazyMaterialSelectionDialog.Dialog
      open={dialog !== null}
      onOpenChange={(open) => {
        if (!open) setDialog(null);
      }}
      dialog={shown}
      setDialog={setDialog}
      items={materialDialog.pickerItems}
      locations={materialDialog.pickerLocations}
      isSearching={materialDialog.isPickerLoading}
      searchFailed={materialDialog.searchFailed}
      onRetrySearch={materialDialog.retrySearch}
      supplierCatalog={materialDialog.supplierCatalog}
      {...props}
    />
  );
}

type JobMaterialLines = ReturnType<typeof useJobMaterialLines>;

function NoMaterialLines({ isProjectContext, readOnly }: { isProjectContext: boolean; readOnly: boolean }) {
  return (
    <EmptyState
      size="compact"
      title={isProjectContext ? 'Noch kein direktes Projektmaterial erfasst.' : 'Noch kein Material erfasst.'}
      reason="Hier ist noch kein Material geplant oder entnommen."
      nextStep={
        readOnly
          ? 'Geplantes und entnommenes Material erscheint hier.'
          : 'Planen speichert nur den Bedarf. Entnehmen bucht die tatsächliche Bewegung im Lager.'
      }
    />
  );
}

/** The section's own lines; take, return and edit open the dialog while the line shows busy. */
function JobMaterialLineList({
  lines,
  busyLines,
  isProjectContext,
  materialLine,
  locations,
  catalogFailure,
  readOnly,
  openDialog,
  onDelete,
  workCancelled,
  reserve,
}: Pick<JobMaterialLines, 'lines' | 'busyLines' | 'reserve'> & {
  isProjectContext: boolean;
  workCancelled: boolean;
  materialLine: OfficeMaterialParts['materialLine'];
  locations: InventoryLocation[];
  catalogFailure: ReadFailure | null;
  readOnly: boolean;
  openDialog: ReturnType<typeof useJobMaterialDialog>['openDialog'];
  onDelete: (lineId: string) => void;
}) {
  const [reservingLineId, setReservingLineId] = useState<string | null>(null);
  const reservingLine = lines.items.find(({ item }) => item.id === reservingLineId)?.item;
  const loadingReservation = lazyMaterialReservationDialog.useWaiting(!!reservingLine);
  if (lines.items.length === 0)
    return <NoMaterialLines isProjectContext={isProjectContext} readOnly={readOnly} />;
  return (
    <div>
      {lines.items.map(({ item: line, isOptimistic }) =>
        materialLine({
          line,
          pending:
            isOptimistic || busyLines.isBusy(line.id) || (loadingReservation && reservingLine === line) ? (
              <InlinePending active />
            ) : null,
          locations,
          locationsUnknown: catalogFailure !== null,
          readOnly,
          onTake: () => void busyLines.run(line.id, () => openDialog('take', line)),
          onUse: () => void busyLines.run(line.id, () => openDialog('use', line)),
          onReturn: () => void busyLines.run(line.id, () => openDialog('return', line)),
          onEdit: () => void busyLines.run(line.id, () => openDialog('edit', line)),
          onDelete: () => onDelete(line.id),
          onReserve:
            workCancelled && (!isProjectContext || !line.reservations.length)
              ? undefined
              : () => setReservingLineId(line.id),
        }),
      )}
      {reservingLine && (
        <lazyMaterialReservationDialog.Dialog
          open
          line={reservingLine}
          workCancelled={workCancelled}
          locations={locations}
          catalogFailure={catalogFailure}
          onOpenChange={(open) => {
            if (!open) setReservingLineId(null);
          }}
          reserve={reserve}
        />
      )}
    </div>
  );
}
