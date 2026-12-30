'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';

import { ListRow } from '@/components/ui/list-row';
import { figureClass } from '@/components/ui/figure';
import { EmptyState } from '@/components/ui/empty-state';
import { LiveDot } from '@/components/ui/live-dot';
import { PlainButton } from '@/components/ui/plain-button';
import { Progress } from '@/components/ui/progress';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { cn, formatBerlin, formatBerlinTime } from '@/lib/utils';
import { formatDurationOrDash } from './job-detail-format';
import { PersonAvatar, getSessionPersonName } from './job-detail-person';
import type { JobDetailTimeSummary } from './use-job-detail-time-summary';
import { SectionTitle } from '@/components/shared/section-title';
import { StaleRegion } from '@/components/shared/stale-region';

function JobDetailActiveWorkers({ activeWorkers }: Pick<JobDetailTimeSummary, 'activeWorkers'>) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <LiveDot />
        <p className="text-sm font-medium">Aktiv in Arbeit</p>
      </div>
      <div className="divide-y">
        {activeWorkers.map((worker) => (
          <ListRow variant="record" key={worker.userId} className="flex items-center gap-3">
            <PersonAvatar person={worker.person} className="size-8" fallbackClassName="text-xs font-medium" />
            <div className="min-w-0 flex-1">
              <p className="wrap-anywhere text-sm font-medium">{worker.name}</p>
              <p className="text-xs text-muted-foreground">
                Eingestempelt seit {formatBerlinTime(worker.clockIn.timestamp)}
                {' · '}
                {formatDurationOrDash(Math.round(worker.liveMinutes))}
                {worker.isPending ? ' · ausstehend' : ''}
              </p>
            </div>
          </ListRow>
        ))}
      </div>
    </div>
  );
}

type JobDetailTimeProgressProps = {
  totalMinutes: number;
  progressTargetMinutes: number;
};

function JobDetailTimeProgress({ totalMinutes, progressTargetMinutes }: JobDetailTimeProgressProps) {
  const progressPercentage = Math.min(100, (totalMinutes / progressTargetMinutes) * 100);
  const overrunMinutes = totalMinutes > progressTargetMinutes ? totalMinutes - progressTargetMinutes : 0;

  return (
    <div>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Fortschritt nach Arbeitsaufwand</p>
          <p className={figureClass('row')}>
            {formatDurationOrDash(Math.round(totalMinutes))} / {formatDurationOrDash(progressTargetMinutes)}
          </p>
        </div>
        <p className="text-xs font-medium text-muted-foreground tabular-nums">
          {Math.round((totalMinutes / progressTargetMinutes) * 100)}%
        </p>
      </div>
      <Progress value={progressPercentage} label="Erfasste Zeit gegenüber dem geplanten Aufwand" />
      {overrunMinutes > 0 && (
        <p className="mt-2 text-xs text-warning-text">
          {formatDurationOrDash(overrunMinutes)} über dem geplanten Arbeitsaufwand
        </p>
      )}
    </div>
  );
}

function JobDetailEmployeeMinutes({ perEmployeeMinutes }: Pick<JobDetailTimeSummary, 'perEmployeeMinutes'>) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">Pro Mitarbeiter</p>
      <div className="divide-y">
        {perEmployeeMinutes.map((emp) => (
          <ListRow
            variant="record"
            key={emp.userId}
            className="flex items-center justify-between gap-3 text-sm"
          >
            <div className="flex min-w-0 items-center gap-2">
              <PersonAvatar person={emp.person} className="size-7" fallbackClassName="text-xs font-medium" />
              <span className="wrap-anywhere font-medium">{emp.name}</span>
              {emp.isLive && <LiveDot />}
            </div>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {formatDurationOrDash(Math.round(emp.minutes))}
            </span>
          </ListRow>
        ))}
      </div>
    </div>
  );
}

type JobDetailSessionTimelineProps = Pick<
  JobDetailTimeSummary,
  'allSessions' | 'sessionPeople' | 'getSessionDurationMinutes'
> & {
  showAllSessions: boolean;
  setShowAllSessions: (show: boolean) => void;
};

function JobDetailSessionTimeline({
  allSessions,
  sessionPeople,
  getSessionDurationMinutes,
  showAllSessions,
  setShowAllSessions,
}: JobDetailSessionTimelineProps) {
  return (
    <div>
      <PlainButton
        onClick={() => setShowAllSessions(!showAllSessions)}
        aria-expanded={showAllSessions}
        className="flex min-h-11 w-full items-center justify-between gap-2 text-action font-semibold text-muted-foreground hover:text-foreground"
      >
        <span>Einzelne Einträge ({allSessions.length})</span>
        <ChevronDown className={cn('size-3.5 transition-transform', showAllSessions && 'rotate-180')} />
      </PlainButton>

      {showAllSessions && (
        <div className="mt-2 divide-y">
          {allSessions.map((session) => {
            if (!session.clockIn) return null;

            const member = sessionPeople.get(session.clockIn.userId);
            return (
              <ListRow variant="record" key={session.clockIn.id} className="flex items-center gap-3 text-sm">
                <PersonAvatar person={member} className="size-7" fallbackClassName="text-xs font-medium" />
                <div className="min-w-0 flex-1">
                  <p className="wrap-anywhere text-sm font-medium">{getSessionPersonName(member)}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatBerlin(session.clockIn.timestamp, 'date')}
                    {' · '}
                    {formatBerlinTime(session.clockIn.timestamp)}
                    {' – '}
                    {session.clockOut ? formatBerlinTime(session.clockOut.timestamp) : 'offen'}
                  </p>
                </div>
                <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                  {formatDurationOrDash(Math.round(getSessionDurationMinutes(session)))}
                </span>
              </ListRow>
            );
          })}
        </div>
      )}
    </div>
  );
}

type JobDetailTimeCardProps = {
  isLoadingTime: boolean;
  /** A refresh failed: the recorded times are last-known. */
  isTimeStale: boolean;
  retryTime: () => Promise<void>;
  progressTargetMinutes: number | null;
  /** Null when no read has succeeded: once loading ends, the first read failed. */
  timeSummary: JobDetailTimeSummary | null;
};

export function JobDetailTimeCard({
  isLoadingTime,
  isTimeStale,
  retryTime,
  progressTargetMinutes,
  timeSummary,
}: JobDetailTimeCardProps) {
  return (
    <section aria-labelledby="job-time-title" className="space-y-3">
      <SectionTitle as="h2" id="job-time-title" className="text-foreground">
        Zeiterfassung &amp; Aktivität
      </SectionTitle>

      {isLoadingTime ? (
        <div className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-8 w-1/2" />
        </div>
      ) : timeSummary === null ? (
        <SectionError title="Die Einträge konnten nicht geladen werden" onRetry={retryTime} />
      ) : (
        <StaleRegion stale={isTimeStale} onRetry={retryTime} className="space-y-4">
          <JobDetailRecordedTime progressTargetMinutes={progressTargetMinutes} timeSummary={timeSummary} />
        </StaleRegion>
      )}
    </section>
  );
}

/** What the last successful read holds: the empty state, or the sums and entries. */
function JobDetailRecordedTime({
  progressTargetMinutes,
  timeSummary,
}: {
  progressTargetMinutes: number | null;
  timeSummary: JobDetailTimeSummary;
}) {
  const [showAllSessions, setShowAllSessions] = useState(false);
  const { activeWorkers, allSessions, perEmployeeMinutes, totalMinutes } = timeSummary;
  const hasProgressTarget = progressTargetMinutes !== null && progressTargetMinutes > 0;
  const hasAnySessions = allSessions.length > 0;

  if (!hasAnySessions && !hasProgressTarget)
    return (
      <EmptyState
        size="compact"
        title="Noch keine Arbeitszeiten für diesen Auftrag erfasst."
        reason="Bisher hat niemand Zeit auf diesen Auftrag gestempelt."
        nextStep="Sobald jemand daran arbeitet, erscheinen Summen und Einträge hier von selbst."
      />
    );
  return (
    <>
      {activeWorkers.length > 0 && <JobDetailActiveWorkers activeWorkers={activeWorkers} />}

      {hasProgressTarget ? (
        <JobDetailTimeProgress totalMinutes={totalMinutes} progressTargetMinutes={progressTargetMinutes} />
      ) : (
        <p className="text-xs font-medium text-muted-foreground">Kein geplanter Arbeitsaufwand hinterlegt.</p>
      )}

      {/* Per-employee breakdown */}
      {perEmployeeMinutes.length > 0 && <JobDetailEmployeeMinutes perEmployeeMinutes={perEmployeeMinutes} />}

      {/* Session timeline */}
      {hasAnySessions && (
        <JobDetailSessionTimeline
          allSessions={allSessions}
          sessionPeople={timeSummary.sessionPeople}
          getSessionDurationMinutes={timeSummary.getSessionDurationMinutes}
          showAllSessions={showAllSessions}
          setShowAllSessions={setShowAllSessions}
        />
      )}
    </>
  );
}
