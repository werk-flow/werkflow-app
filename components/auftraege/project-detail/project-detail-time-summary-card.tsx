'use client';

import { useState } from 'react';
import { ChevronRight, Clock } from 'lucide-react';

import { EmptyState } from '@/components/ui/empty-state';
import { PlainButton } from '@/components/ui/plain-button';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { cn } from '@/lib/utils';
import type { useProjectDetailTime } from './use-project-detail-time';
import { SectionTitle } from '@/components/shared/section-title';
import { StaleRegion } from '@/components/shared/stale-region';
import { figureClass } from '@/components/ui/figure';

type ProjectTimeSummary = ReturnType<typeof useProjectDetailTime>['projectTimeSummary'];

type ProjectDetailTimeSummaryCardProps = {
  bare?: boolean;
  isLoadingTime: boolean;
  timeLoadError: boolean;
  /** A refresh failed: the totals are last-known. */
  timeStale: boolean;
  onRetry: () => Promise<unknown>;
  projectTimeSummary: ProjectTimeSummary;
};

export function ProjectDetailTimeSummaryCard({
  bare = false,
  isLoadingTime,
  timeLoadError,
  timeStale,
  onRetry,
  projectTimeSummary,
}: ProjectDetailTimeSummaryCardProps) {
  const [showTimeDetails, setShowTimeDetails] = useState(false);

  return (
    <div className={bare ? undefined : 'rounded-lg border bg-card p-4 sm:p-5'}>
      <SectionTitle icon={<Clock className="size-4" />} className={cn('mb-4', bare && 'text-foreground')}>
        Gesamte Zeiterfassung
      </SectionTitle>

      {isLoadingTime ? (
        <div className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-8 w-3/4" />
        </div>
      ) : timeLoadError ? (
        <SectionError
          title="Die Arbeitszeiten für dieses Projekt konnten nicht geladen werden"
          onRetry={onRetry}
        />
      ) : (
        <StaleRegion stale={timeStale} onRetry={onRetry} className="space-y-4">
          {projectTimeSummary.totalMinutes === 0 ? (
            <EmptyState
              size="compact"
              title="Noch keine Arbeitszeiten für dieses Projekt erfasst."
              reason="Auf die Aufträge dieses Projekts hat noch niemand Zeit gestempelt."
              nextStep="Summen erscheinen hier, sobald jemand daran arbeitet."
            />
          ) : (
            <>
              <div className="rounded-md bg-panel p-3">
                <p className="text-xs text-muted-foreground">Gesamtstunden (alle Aufträge)</p>
                <p className={figureClass('key')}>
                  {formatDuration(Math.round(projectTimeSummary.totalMinutes))}
                </p>
              </div>

              {projectTimeSummary.perJob.length > 0 && (
                <div>
                  <PlainButton
                    onClick={() => setShowTimeDetails(!showTimeDetails)}
                    aria-expanded={showTimeDetails}
                    className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-hover transition-colors"
                  >
                    <span>Pro Auftrag ({projectTimeSummary.perJob.length})</span>
                    {/* ChevronDown here duplicates list controls in the Arbeitsvorlagen prefetch. */}
                    <ChevronRight
                      className={cn(
                        'size-3.5 transition-transform',
                        showTimeDetails ? 'rotate-270' : 'rotate-90',
                      )}
                    />
                  </PlainButton>

                  {showTimeDetails && (
                    <div className="mt-2 divide-y rounded-md border">
                      {projectTimeSummary.perJob.map((jobTime) => (
                        <ProjectDetailJobTimeRow key={jobTime.jobId} jobTime={jobTime} />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </StaleRegion>
      )}
    </div>
  );
}

function ProjectDetailJobTimeRow({ jobTime }: { jobTime: ProjectTimeSummary['perJob'][number] }) {
  const targetMinutes =
    jobTime.plannedWorkingMinutes && jobTime.plannedWorkingMinutes > 0 ? jobTime.plannedWorkingMinutes : null;
  const hasTarget = targetMinutes !== null;
  const progressPercentage = hasTarget ? Math.min(100, (jobTime.minutes / targetMinutes) * 100) : 0;
  const overrunMinutes = hasTarget && jobTime.minutes > targetMinutes ? jobTime.minutes - targetMinutes : 0;
  return (
    <div className="space-y-2 px-3 py-2.5">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="truncate font-medium">{jobTime.title}</span>
        <span className="shrink-0 tabular-nums text-muted-foreground">
          {formatDuration(Math.round(jobTime.minutes))}
        </span>
      </div>
      {hasTarget ? (
        <>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {formatDuration(Math.round(jobTime.minutes))} / {formatDuration(targetMinutes)}
            </span>
            <span className="tabular-nums">{Math.round((jobTime.minutes / targetMinutes) * 100)}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary-text transition-all"
              style={{ width: `${progressPercentage}%` }}
            />
          </div>
          {overrunMinutes > 0 && (
            <p className="text-xs text-warning-text">
              {formatDuration(overrunMinutes)} über dem geplanten Arbeitsaufwand
            </p>
          )}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">Kein geplanter Arbeitsaufwand hinterlegt.</p>
      )}
    </div>
  );
}
