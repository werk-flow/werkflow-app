'use client';

import { formatBerlin } from '@/lib/utils';
import { ArrowRightLeft, Briefcase, Clock, SlidersHorizontal, Square } from 'lucide-react';
import { useState, type ReactElement } from 'react';

import { useFieldTab } from '@/components/shared/field-record-slots';
import { useClockState } from '@/components/clock-state-context';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { TimeActivityDialog } from '@/components/time-activity-dialog';
import { SectionError } from '@/components/ui/section-error';
import { usePendingTask } from '@/hooks/use-server-action';
import { TIME_ACTIVITY_LABELS, type TimeEntry } from '@/lib/time-tracking/types';
import {
  intervalAnchor,
  jobActivityIntervals,
  type ActivityInterval,
} from '@/lib/time-tracking/activity-intervals';
import { intervalDurationLabel, intervalSpanLabel } from '@/lib/time-tracking/activity-interval-labels';
import { SectionTitle } from '@/components/shared/section-title';

/** Day, activity and span of one of the worker's times on this job. */
function sessionLabel(interval: ActivityInterval): string {
  const day = formatBerlin(intervalAnchor(interval).timestamp, 'date');
  const activity = interval.kind === 'work' ? '' : `${TIME_ACTIVITY_LABELS[interval.kind]} · `;
  return `${day}, ${activity}${intervalSpanLabel(interval)}`;
}

function FieldWorkPackTimeSessions({ sessions }: { sessions: readonly ActivityInterval[] }) {
  return sessions.length === 0 ? (
    <EmptyState
      size="compact"
      className="mt-4"
      title="Noch keine Arbeitszeit."
      reason="Du hast auf diesen Auftrag noch nicht gestempelt."
      nextStep="Sobald du stempelst, steht deine Zeit hier."
    />
  ) : (
    <div className="mt-4 divide-y rounded-md border">
      {sessions.map((session) => (
        <div key={session.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
          <div>
            <p className="font-medium tabular-nums">{sessionLabel(session)}</p>
            {session.status === 'pending' && (
              <p className="text-xs text-muted-foreground">Änderung wartet auf Prüfung</p>
            )}
          </div>
          <span className="shrink-0 tabular-nums text-muted-foreground">
            {intervalDurationLabel(session)}
          </span>
        </div>
      ))}
    </div>
  );
}

type ClockState = ReturnType<typeof useClockState>;

type FieldWorkPackClockChange = Pick<ClockState, 'clockIn' | 'clockOut' | 'switchJob'> & {
  jobId: string;
  isClockedIntoThisJob: boolean | undefined;
  isClockedIntoAnotherJob: boolean | undefined;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  openActivityDialog: () => void;
};

/** Clocks the worker out of, over to, or into this job, and reports the outcome. */
async function changeFieldWorkPackClock({
  jobId,
  isClockedIntoThisJob,
  isClockedIntoAnotherJob,
  clockIn,
  clockOut,
  switchJob,
  showBanner,
  openActivityDialog,
}: FieldWorkPackClockChange): Promise<void> {
  const result = isClockedIntoThisJob
    ? await clockOut()
    : isClockedIntoAnotherJob
      ? await switchJob(jobId)
      : await clockIn(jobId);
  if (!result.success) {
    showBanner({
      variant: 'error',
      message:
        'Die Zeiterfassung konnte nicht geändert werden. Bitte prüfe den aktuellen Stand und versuche es erneut.',
    });
    return;
  }
  if (result.outcome === 'recovery_required') {
    openActivityDialog();
    showBanner({
      variant: 'info',
      message: 'Die Erfassung ist ungewöhnlich lang. Bitte prüfe sie, bevor du sie beendest oder fortsetzt.',
    });
    return;
  }
  // transitionTimeActivity's response renders the route with the new entries.
  showBanner({
    variant: 'success',
    message: isClockedIntoThisJob
      ? 'Die Arbeitszeit wurde beendet.'
      : isClockedIntoAnotherJob
        ? 'Die Zeiterfassung läuft jetzt für diesen Auftrag.'
        : 'Die Arbeitszeit wurde für diesen Auftrag gestartet.',
  });
}

/** The section's title and, unless read-only, its clock controls. */
function FieldWorkPackTimeHeader({
  readOnly,
  isClockBusy,
  clockUnavailable,
  isClockedIntoThisJob,
  isClockedIntoAnotherJob,
  onChangeClock,
  onChooseActivity,
}: {
  readOnly: boolean;
  isClockBusy: boolean;
  clockUnavailable: boolean;
  isClockedIntoThisJob: boolean | undefined;
  isClockedIntoAnotherJob: boolean | undefined;
  onChangeClock: () => void;
  onChooseActivity: () => void;
}): ReactElement {
  const field = useFieldTab();
  const ClockActionIcon = isClockedIntoThisJob
    ? Square
    : isClockedIntoAnotherJob
      ? ArrowRightLeft
      : Briefcase;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <SectionTitle as="h2" id="field-time-heading" icon={<Clock className="size-4" />}>
          Meine Zeit
        </SectionTitle>
        <p className="mt-1 text-sm text-muted-foreground">
          Zeiten bleiben von Planung und Material getrennt. Der erste Start kann den Arbeitsstand beginnen.
        </p>
      </div>
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={field ? 'outline' : 'default'}
            pending={isClockBusy}
            disabled={clockUnavailable}
            onClick={onChangeClock}
          >
            <ClockActionIcon className="size-4" />
            {isClockedIntoThisJob
              ? 'Arbeitszeit beenden'
              : isClockedIntoAnotherJob
                ? 'Zu diesem Auftrag wechseln'
                : 'Arbeitszeit starten'}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isClockBusy || clockUnavailable}
            onClick={onChooseActivity}
          >
            <SlidersHorizontal className="size-4" />
            Aktivität wählen
          </Button>
        </div>
      )}
    </div>
  );
}

/** The clock state, retries and this job's sessions behind the time section. */
function useFieldWorkPackTimeState({
  jobId,
  currentUserId,
  entries,
}: {
  jobId: string;
  currentUserId: string;
  entries: TimeEntry[];
}) {
  const { showBanner } = useBanner();
  const {
    state,
    isLoading,
    isPending,
    statusError,
    retry: retryStatus,
    clockIn,
    clockOut,
    switchJob,
  } = useClockState();
  const { run: runStatusRetry, isPending: isRetryingStatus } = usePendingTask();
  const { refresh: refreshRoute, isPending: isRefreshing } = useRouterRefresh();
  // The provider's `isPending` ends with the server call; the clock-state
  // refresh it awaits afterwards is part of the same click, so the button
  // stays in its pending state until the new label can be shown.
  const { run: runClockChange, isPending: isChangingClock } = usePendingTask();
  const isClockBusy = isLoading || isPending || isChangingClock;
  const [activityDialogOpen, setActivityDialogOpen] = useState(false);
  const sessions = jobActivityIntervals(
    entries.filter((entry) => entry.userId === currentUserId),
    jobId,
  );
  const isClockedIntoThisJob = state?.isClockedIn && state.activeJobId === jobId;
  const isClockedIntoAnotherJob = state?.isClockedIn && state.activeJobId !== jobId;

  function changeClock(): Promise<void> {
    return changeFieldWorkPackClock({
      jobId,
      isClockedIntoThisJob,
      isClockedIntoAnotherJob,
      clockIn,
      clockOut,
      switchJob,
      showBanner,
      openActivityDialog: () => setActivityDialogOpen(true),
    });
  }

  return {
    state,
    statusError,
    retryStatus,
    runStatusRetry,
    isRetryingStatus,
    refreshRoute,
    isRefreshing,
    runClockChange,
    isClockBusy,
    activityDialogOpen,
    setActivityDialogOpen,
    sessions,
    isClockedIntoThisJob,
    isClockedIntoAnotherJob,
    changeClock,
  };
}

export function FieldWorkPackTimeSection({
  jobId,
  currentUserId,
  entries,
  loadError,
  readOnly,
}: {
  jobId: string;
  currentUserId: string;
  entries: TimeEntry[];
  loadError: boolean;
  readOnly: boolean;
}): ReactElement {
  const field = useFieldTab();
  const {
    state,
    statusError,
    retryStatus,
    runStatusRetry,
    isRetryingStatus,
    refreshRoute,
    isRefreshing,
    runClockChange,
    isClockBusy,
    activityDialogOpen,
    setActivityDialogOpen,
    sessions,
    isClockedIntoThisJob,
    isClockedIntoAnotherJob,
    changeClock,
  } = useFieldWorkPackTimeState({ jobId, currentUserId, entries });

  return (
    <section
      id="zeit"
      className={field ? undefined : 'rounded-lg border bg-card p-4 sm:p-5'}
      aria-labelledby="field-time-heading"
    >
      {state?.organizationId && (
        <TimeActivityDialog
          open={activityDialogOpen}
          onOpenChange={setActivityDialogOpen}
          organizationId={state.organizationId}
          preferredJobId={jobId}
        />
      )}
      <FieldWorkPackTimeHeader
        readOnly={readOnly}
        isClockBusy={isClockBusy}
        clockUnavailable={Boolean(statusError) || !state?.organizationId}
        isClockedIntoThisJob={isClockedIntoThisJob}
        isClockedIntoAnotherJob={isClockedIntoAnotherJob}
        onChangeClock={() => void runClockChange(changeClock)}
        onChooseActivity={() => setActivityDialogOpen(true)}
      />

      {statusError && (
        <SectionError
          title="Der aktuelle Zeitstatus konnte nicht sicher geladen werden"
          className="mt-3"
          onRetry={() => void runStatusRetry(retryStatus)}
          retryPending={isRetryingStatus}
        >
          Die Zeiterfassung ist erst nach dem erneuten Laden wieder verfügbar.
        </SectionError>
      )}
      {loadError ? (
        <SectionError
          title="Deine bisherigen Zeiten zu diesem Auftrag konnten nicht geladen werden"
          className="mt-4"
          onRetry={refreshRoute}
          retryPending={isRefreshing}
        />
      ) : (
        <FieldWorkPackTimeSessions sessions={sessions} />
      )}
    </section>
  );
}
