'use client';

import { AlertTriangle, CalendarCheck, CalendarDays, Send } from 'lucide-react';

import type { useBusyIds } from '@/hooks/use-busy-id';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Section } from '@/components/shared/section';
import { DispatchVisitsLoading } from './dispatch-visits-loading';
import { InlinePending } from '@/components/ui/inline-pending';
import {
  DISPATCH_OVERVIEW_MAX_OFFSET_DAYS,
  type DispatchOverview,
  type DispatchOverviewOccurrence,
} from '@/lib/dispatch/types';
import { formatCommitmentWindow } from '@/lib/commitments/types';
import { lazyDispatchIssueDialog } from './dispatch-issue-dialog-lazy';
import { RecipientChips } from './dispatch-panel-recipient-chips';
import type { DispatchPanelRowDialogState } from './dispatch-panel-row-dialogs';
import { formatOccurrenceSchedule } from './dispatch-panel-schedule';
import type { DispatchPanelBatch } from './use-dispatch-panel-batch';

type RowBusy = Pick<ReturnType<typeof useBusyIds>, 'isBusy'>;

type DispatchPanelOccurrenceActionsProps = {
  entry: DispatchOverviewOccurrence;
  rowBusy: RowBusy;
  dialogs: DispatchPanelRowDialogState;
};

/** The dialogs a planned visit can open: send, withdraw, and customer commitment. */
function DispatchPanelOccurrenceActions({ entry, rowBusy, dialogs }: DispatchPanelOccurrenceActionsProps) {
  const { dispatch, commitment } = entry;
  const { setIssueTarget, setCancelDispatch, setCommitmentEntry, setWithdrawCommitment } = dialogs;

  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {!dispatch && entry.assignedEmployeeRecordIds.length > 0 && (
        <Button
          variant="outline"
          size="sm"
          disabled={rowBusy.isBusy(entry.occurrenceId)}
          onPointerEnter={lazyDispatchIssueDialog.preload}
          onFocus={lazyDispatchIssueDialog.preload}
          onClick={() => setIssueTarget({ occurrenceId: entry.occurrenceId })}
        >
          <Send className="size-3.5" />
          Einsatz senden
        </Button>
      )}
      {!dispatch && entry.assignedEmployeeRecordIds.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Keine Personen zugewiesen – zuerst im Kalender zuweisen.
        </p>
      )}
      {dispatch && (
        <Button
          variant="outline"
          size="sm"
          disabled={rowBusy.isBusy(entry.occurrenceId)}
          onClick={() =>
            setCancelDispatch({
              dispatchId: dispatch.dispatchId,
              rowKey: entry.occurrenceId,
            })
          }
        >
          Einsatz zurückziehen …
        </Button>
      )}
      {commitment ? (
        <>
          {entry.commitmentMismatch && (
            <Button
              variant="outline"
              size="sm"
              disabled={rowBusy.isBusy(entry.occurrenceId)}
              onClick={() => setCommitmentEntry(entry)}
            >
              Neue Zusage erfassen
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={rowBusy.isBusy(entry.occurrenceId)}
            onClick={() =>
              setWithdrawCommitment({
                commitmentId: commitment.commitmentId,
                rowKey: entry.occurrenceId,
              })
            }
          >
            Zusage zurückziehen …
          </Button>
        </>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={rowBusy.isBusy(entry.occurrenceId)}
          onClick={() => setCommitmentEntry(entry)}
        >
          Zusage erfassen
        </Button>
      )}
    </div>
  );
}

type DispatchPanelOccurrenceRowProps = DispatchPanelOccurrenceActionsProps & {
  batch: DispatchPanelBatch;
};

function DispatchPanelOccurrenceRow({ entry, rowBusy, dialogs, batch }: DispatchPanelOccurrenceRowProps) {
  const { batchMode, selectedIds, setSelectedIds, eligibleForBatch } = batch;

  return (
    <div className="border-b py-3" data-dispatch-occurrence={entry.occurrenceId}>
      <div className="flex items-start gap-1.5">
        {batchMode ? (
          <Checkbox
            className="mt-0.5"
            checked={selectedIds.has(entry.occurrenceId)}
            disabled={!eligibleForBatch.some((candidate) => candidate.occurrenceId === entry.occurrenceId)}
            onCheckedChange={(checked) =>
              setSelectedIds((previous) => {
                const next = new Set(previous);
                if (checked) next.add(entry.occurrenceId);
                else next.delete(entry.occurrenceId);
                return next;
              })
            }
            aria-label={`${entry.title} für Verschiebung auswählen`}
          />
        ) : (
          <CalendarDays className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <span className="min-w-0 flex-1 truncate" title={entry.title}>
              {entry.title}
              {entry.jobNumber && (
                <span className="ml-1.5 tabular-nums text-xs text-muted-foreground">{entry.jobNumber}</span>
              )}
            </span>
            <InlinePending active={rowBusy.isBusy(entry.occurrenceId)} label="Wird aktualisiert" />
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {formatOccurrenceSchedule(entry)}
            {entry.clientName ? ` · ${entry.clientName}` : ''}
            {entry.dispatch && ` · Version ${entry.dispatch.revisionNumber}`}
          </p>
          {entry.siteName && (
            <p className="text-xs text-muted-foreground">
              {entry.siteName}
              {entry.siteAccessNotes ? ` · ${entry.siteAccessNotes}` : ''}
            </p>
          )}
          {entry.commitment && (
            <p
              className={`mt-1 flex items-center gap-1 text-xs ${
                entry.commitmentMismatch ? 'font-medium text-warning-text' : 'text-muted-foreground'
              }`}
              data-commitment-mismatch={entry.commitmentMismatch ? 'true' : 'false'}
            >
              {entry.commitmentMismatch ? (
                <AlertTriangle className="size-3.5 shrink-0" />
              ) : (
                <CalendarCheck className="size-3.5 shrink-0" />
              )}
              Zusage:{' '}
              {formatCommitmentWindow({
                committedDate: entry.commitment.committedDate,
                windowStartTime: entry.commitment.windowStartTime,
                windowEndTime: entry.commitment.windowEndTime,
              })}
              {entry.commitmentMismatch && ' – weicht vom Plan ab'}
            </p>
          )}
          {entry.dispatch ? (
            <RecipientChips recipients={entry.dispatch.recipients} />
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">Noch nicht versendet</p>
          )}
          {!batchMode && <DispatchPanelOccurrenceActions entry={entry} rowBusy={rowBusy} dialogs={dialogs} />}
        </div>
      </div>
    </div>
  );
}

type DispatchPanelOccurrencesProps = {
  overview: DispatchOverview | null;
  rowBusy: RowBusy;
  dialogs: DispatchPanelRowDialogState;
  batch: DispatchPanelBatch;
};

export function DispatchPanelOccurrences({
  overview,
  rowBusy,
  dialogs,
  batch,
}: DispatchPanelOccurrencesProps) {
  const visits = overview?.occurrences;
  return (
    <Section
      density="compact"
      title={`Geplante Besuche (nächste ${DISPATCH_OVERVIEW_MAX_OFFSET_DAYS} Tage)`}
      {...(visits && { count: visits.length })}
      state={
        !visits
          ? { kind: 'loading', skeleton: <DispatchVisitsLoading /> }
          : !visits.length
            ? {
                kind: 'empty',
                empty: {
                  size: 'compact',
                  title: 'Keine geplanten Auftragsbesuche im Zeitraum.',
                  reason: `In den nächsten ${DISPATCH_OVERVIEW_MAX_OFFSET_DAYS} Tagen steht kein Besuch an.`,
                  nextStep: 'Geplante Besuche erscheinen hier zum Versenden an die Monteure.',
                },
              }
            : {
                kind: 'ready',
                content: (
                  <div className="min-w-0">
                    {visits.map((entry) => (
                      <DispatchPanelOccurrenceRow
                        key={entry.occurrenceId}
                        entry={entry}
                        rowBusy={rowBusy}
                        dialogs={dialogs}
                        batch={batch}
                      />
                    ))}
                  </div>
                ),
              }
      }
    />
  );
}
