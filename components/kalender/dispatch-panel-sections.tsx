'use client';

import { Section } from '@/components/shared/section';
import { SectionTitle } from '@/components/shared/section-title';
import { X } from 'lucide-react';

import type { useBusyIds } from '@/hooks/use-busy-id';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import type { DispatchOverview } from '@/lib/dispatch/types';
import { RecipientChips } from './dispatch-panel-recipient-chips';
import type { DispatchPanelRowDialogState } from './dispatch-panel-row-dialogs';
import type { DispatchPanelOpenChallenge } from './use-dispatch-panel-overview';

type RowBusy = Pick<ReturnType<typeof useBusyIds>, 'isBusy'>;

type DispatchPanelHeaderProps = {
  overview: DispatchOverview | null;
  batchMode: boolean;
  onToggleBatchMode: () => void;
  onClose: () => void;
  stale: boolean;
};

export function DispatchPanelHeader({
  overview,
  batchMode,
  onToggleBatchMode,
  onClose,
  stale,
}: DispatchPanelHeaderProps) {
  const count = overview?.openChallengeCount ?? 0;
  return (
    <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-1 border-b px-3 py-2 sm:px-4">
      <div className="flex items-baseline gap-1.5">
        <SectionTitle as="h2" className="text-foreground">
          Einsätze
        </SectionTitle>
        {count > 0 && (
          <span className="text-action text-muted-foreground">
            {count} Rückfrage{count === 1 ? '' : 'n'}
          </span>
        )}
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        {(batchMode || (overview && !stale && overview.occurrences.length > 0)) && (
          <Button variant={batchMode ? 'selected' : 'outline'} size="sm" onClick={onToggleBatchMode}>
            {batchMode ? 'Auswahl beenden' : 'Verschieben'}
          </Button>
        )}
        <Button variant="ghost" size="icon" label="Einsätze schließen" onClick={onClose}>
          <X aria-hidden />
        </Button>
      </div>
    </div>
  );
}

function DispatchSection({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <Section title={title} count={count} density="compact" state={{ kind: 'ready', content: children }} />
  );
}

type DispatchPanelChallengesProps = {
  openChallenges: DispatchPanelOpenChallenge[];
  rowBusy: RowBusy;
  setResolveChallengeId: DispatchPanelRowDialogState['setResolveChallengeId'];
};

export function DispatchPanelChallenges({
  openChallenges,
  rowBusy,
  setResolveChallengeId,
}: DispatchPanelChallengesProps) {
  return (
    <DispatchSection title="Offene Rückfragen" count={openChallenges.length}>
      <div className="divide-y">
        {openChallenges.map(({ entry, recipient, acknowledgementId }) => (
          <div key={`${entry.occurrenceId}:${recipient.employeeRecordId}`} className="py-3">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <span className="min-w-0 flex-1">
                {recipient.displayName} · {entry.title}
              </span>
              <InlinePending active={rowBusy.isBusy(acknowledgementId)} label="Wird aktualisiert" />
            </p>
            {recipient.challengeReason && (
              <p className="mt-0.5 text-xs text-muted-foreground">{`„${recipient.challengeReason}“`}</p>
            )}
            <div className="mt-2">
              <Button
                variant="outline"
                size="sm"
                disabled={rowBusy.isBusy(acknowledgementId)}
                onClick={() => setResolveChallengeId(acknowledgementId)}
              >
                Plan beibehalten …
              </Button>
            </div>
          </div>
        ))}
      </div>
    </DispatchSection>
  );
}

type DispatchPanelUnscheduledJobsProps = {
  overview: DispatchOverview;
  rowBusy: RowBusy;
  setCancelDispatch: DispatchPanelRowDialogState['setCancelDispatch'];
};

export function DispatchPanelUnscheduledJobs({
  overview,
  rowBusy,
  setCancelDispatch,
}: DispatchPanelUnscheduledJobsProps) {
  return (
    <DispatchSection title="Ohne Termin versendet" count={overview.unscheduledJobs.length}>
      <div className="divide-y">
        {overview.unscheduledJobs.map((entry) => (
          <div key={entry.jobId} className="py-3" data-dispatch-job={entry.jobId}>
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <span className="min-w-0 flex-1">
                {entry.title}
                {entry.jobNumber && (
                  <span className="ml-1.5 tabular-nums text-xs text-muted-foreground">{entry.jobNumber}</span>
                )}
              </span>
              <InlinePending active={rowBusy.isBusy(entry.jobId)} label="Wird aktualisiert" />
            </p>
            <p className="text-xs text-muted-foreground">
              {entry.clientName ?? 'Ohne Kunde'} · ohne festen Termin · Version{' '}
              {entry.dispatch.revisionNumber}
            </p>
            <RecipientChips recipients={entry.dispatch.recipients} />
            <div className="mt-2">
              <Button
                variant="outline"
                size="sm"
                disabled={rowBusy.isBusy(entry.jobId)}
                onClick={() =>
                  setCancelDispatch({
                    dispatchId: entry.dispatch.dispatchId,
                    rowKey: entry.jobId,
                  })
                }
              >
                Einsatz zurückziehen …
              </Button>
            </div>
          </div>
        ))}
      </div>
    </DispatchSection>
  );
}

export function DispatchPanelTravelNotes({ overview }: { overview: DispatchOverview }) {
  return (
    <DispatchSection title="Fahrzeit-Hinweise" count={overview.travelNotes.length}>
      <ul className="divide-y text-xs text-muted-foreground">
        {overview.travelNotes.map((note, index) => (
          <li
            key={index}
            className={note.kind === 'no_gap_different_sites' ? 'py-2 text-warning-text' : 'py-2'}
          >
            {note.kind === 'no_gap_different_sites'
              ? `${note.employeeName}: keine Zeit zwischen „${note.previousTitle}“ und „${note.nextTitle}“ an unterschiedlichen Orten (${note.localDate.split('-').reverse().join('.')}).`
              : `${note.employeeName}: ${note.gapMinutes} Min. zwischen „${note.previousTitle}“ und „${note.nextTitle}“ – Fahrzeit nicht bewertet.`}
          </li>
        ))}
      </ul>
    </DispatchSection>
  );
}
