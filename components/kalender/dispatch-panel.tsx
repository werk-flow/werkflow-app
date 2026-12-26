'use client';

// P1-12: the manager "Einsätze" panel. Calm, dense dispatch coordination:
// which visits are sent, confirmed, challenged, or still undispatched; which
// customer commitments no longer match the plan; explicit batch rescheduling
// with a server-computed preview. No drag gesture here ever sends a message
// or records a commitment silently.

import { StaleRegion } from '@/components/shared/stale-region';
import { useCallback } from 'react';

import { useBusyIds } from '@/hooks/use-busy-id';
import { useBanner } from '@/components/ui/banner';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { ErrorText } from '@/components/ui/error-text';
import { SectionError } from '@/components/ui/section-error';
import type { DispatchOverview } from '@/lib/dispatch/types';
import { DispatchPanelBatchForm, DispatchPanelBatchPreviewDetails } from './dispatch-panel-batch';
import { DispatchPanelOccurrences } from './dispatch-panel-occurrences';
import { DispatchPanelRowDialogs, useDispatchPanelRowDialogs } from './dispatch-panel-row-dialogs';
import {
  DispatchPanelChallenges,
  DispatchPanelHeader,
  DispatchPanelTravelNotes,
  DispatchPanelUnscheduledJobs,
} from './dispatch-panel-sections';
import { usePlanningWarningConfirmation } from './use-planning-warning-dialog';
import { CALENDAR_LAYER_CLASS } from './surface/layers';
import { useDispatchPanelBatch } from './use-dispatch-panel-batch';
import { useDispatchPanelFocus } from './use-dispatch-panel-focus';
import { useDispatchPanelOverview } from './use-dispatch-panel-overview';

type DispatchPanelOverview = ReturnType<typeof useDispatchPanelOverview>;
type RowBusy = ReturnType<typeof useBusyIds>;

/** The scrolling list: its load state, then challenges, occurrences, unscheduled jobs and travel notes. */
function DispatchPanelList({
  overview,
  loadError,
  isStale,
  retry,
  openChallenges,
  rowBusy,
  dialogs,
  batch,
}: {
  overview: DispatchOverview | null;
  loadError: DispatchPanelOverview['loadError'];
  isStale: boolean;
  retry: DispatchPanelOverview['retry'];
  openChallenges: DispatchPanelOverview['openChallenges'];
  rowBusy: RowBusy;
  dialogs: ReturnType<typeof useDispatchPanelRowDialogs>;
  batch: ReturnType<typeof useDispatchPanelBatch>;
}): React.JSX.Element {
  return (
    <div className="flex-1 overflow-y-auto p-4 wrap-anywhere">
      {loadError && <SectionError title={loadError} onRetry={() => void retry()} />}

      <StaleRegion stale={isStale} onRetry={retry} className="space-y-5">
        {openChallenges.length > 0 && (
          <DispatchPanelChallenges
            openChallenges={openChallenges}
            rowBusy={rowBusy}
            setResolveChallengeId={dialogs.setResolveChallengeId}
          />
        )}

        {!loadError && (
          <DispatchPanelOccurrences overview={overview} rowBusy={rowBusy} dialogs={dialogs} batch={batch} />
        )}

        {overview && overview.unscheduledJobs.length > 0 && (
          <DispatchPanelUnscheduledJobs
            overview={overview}
            rowBusy={rowBusy}
            setCancelDispatch={dialogs.setCancelDispatch}
          />
        )}

        {overview && overview.travelNotes.length > 0 && <DispatchPanelTravelNotes overview={overview} />}
      </StaleRegion>
    </div>
  );
}

/**
 * Success path of a row action: the banner fires after persistence (the dialog
 * only reports success once the server confirmed), then the row shows its
 * settle indicator until the re-read lands. `refresh` never rejects: a failed
 * read surfaces through the StaleRegion notice.
 */
function useDispatchRowSettling(
  refresh: DispatchPanelOverview['refresh'],
  onChanged: (() => void) | undefined,
  rowBusy: RowBusy,
  showBanner: ReturnType<typeof useBanner>['showBanner'],
) {
  const afterMutation = useCallback(async () => {
    await refresh();
    onChanged?.();
  }, [refresh, onChanged]);
  const settleRow = useCallback(
    (rowKey: string, message: string) => {
      showBanner({ variant: 'success', message });
      void rowBusy.run(rowKey, afterMutation);
    },
    [afterMutation, rowBusy, showBanner],
  );
  return { afterMutation, settleRow };
}

export function DispatchPanel({ onClose, onChanged }: { onClose: () => void; onChanged?: () => void }) {
  const { showBanner } = useBanner();
  // Row-scoped settle indicator: after a dialog action succeeds, the row it
  // belongs to shows InlinePending until the authoritative re-read lands.
  // Row keys are the occurrence id, the unscheduled job id, or the
  // acknowledgement id of a challenge row.
  const rowBusy = useBusyIds();
  const dialogs = useDispatchPanelRowDialogs();
  const { requestApproval, warningDialog } = usePlanningWarningConfirmation();
  const { today, overview, loadError, isStale, refresh, retry, openChallenges } = useDispatchPanelOverview();
  const panelRef = useDispatchPanelFocus(onClose);
  const { afterMutation, settleRow } = useDispatchRowSettling(refresh, onChanged, rowBusy, showBanner);
  const batch = useDispatchPanelBatch({ overview, today, requestApproval, afterMutation, showBanner });
  const { batchMode, batchPreview, setBatchPreview, isBatchWorking, batchError, runBatchCommit } = batch;

  return (
    <div
      ref={panelRef}
      data-dispatch-panel=""
      role="complementary"
      aria-label="Einsätze"
      tabIndex={-1}
      // `pb-20` keeps the list end and the batch form's submit clear of the clock button.
      className={`${CALENDAR_LAYER_CLASS.panel} flex w-96 max-w-full shrink-0 flex-col border-l bg-background pb-20 outline-none animate-in slide-in-from-right duration-200 max-sm:fixed max-sm:inset-y-0 max-sm:right-0 max-sm:shadow-pop`}
    >
      <DispatchPanelHeader
        overview={overview}
        batchMode={batchMode}
        onToggleBatchMode={batch.toggleBatchMode}
        onClose={onClose}
        stale={isStale}
      />

      <DispatchPanelList
        overview={overview}
        loadError={loadError}
        isStale={isStale}
        retry={retry}
        openChallenges={openChallenges}
        rowBusy={rowBusy}
        dialogs={dialogs}
        batch={batch}
      />

      {batchMode && <DispatchPanelBatchForm batch={batch} stale={isStale} />}

      {batchPreview && (
        <DialogLayout
          open
          size="md"
          onOpenChange={(open) => !open && setBatchPreview(null)}
          title="Verschiebung prüfen"
          description={`${batchPreview.itemCount} Besuch${batchPreview.itemCount === 1 ? '' : 'e'} werden gemeinsam verschoben. Die Änderung erfolgt vollständig oder gar nicht.`}
          state={{
            kind: 'ready',
            content: (
              <div className="space-y-4">
                <DispatchPanelBatchPreviewDetails batchPreview={batchPreview} />
                <ErrorText>{batchError}</ErrorText>
              </div>
            ),
            action: {
              cancel: true,
              label: 'Jetzt verschieben',
              pending: isBatchWorking,
              onClick: () => void runBatchCommit(),
            },
          }}
        />
      )}

      <DispatchPanelRowDialogs dialogs={dialogs} settleRow={settleRow} />

      {warningDialog}
    </div>
  );
}
