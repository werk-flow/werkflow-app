import { Progress } from '@/components/ui/progress';
import { progressJobCount, type countProjectJobs, type DerivedProjectStatus } from '@/lib/jobs/types';
import { TrafficLight } from './project-detail-status';
import { SectionTitle } from '@/components/shared/section-title';
import { figureClass } from '@/components/ui/figure';

type ProjectDetailProgressCardProps = {
  liveDerivedStatus: DerivedProjectStatus;
  /** Null for an employee, who sees only their own jobs and no project-wide count. */
  jobCounts: ReturnType<typeof countProjectJobs> | null;
};

export function ProjectDetailProgressCard({ liveDerivedStatus, jobCounts }: ProjectDetailProgressCardProps) {
  const total = jobCounts ? progressJobCount(jobCounts) : 0;
  const cancelled = jobCounts?.cancelledJobCount ?? 0;
  return (
    <div className="rounded-lg border bg-panel p-5 sm:p-6">
      <div className="flex items-center justify-between">
        <SectionTitle>Fortschritt</SectionTitle>
        <div className="flex items-center gap-2">
          <span className={figureClass('key')}>{liveDerivedStatus.progress}%</span>
          <TrafficLight status={liveDerivedStatus.trafficLight} />
        </div>
      </div>
      <Progress value={liveDerivedStatus.progress} label="Fortschritt des Projekts" className="mt-4 h-2.5" />
      {jobCounts ? (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {total > 0 && (
            <span>
              {jobCounts.completedJobCount} von {total} Aufträgen abgeschlossen
            </span>
          )}
          {jobCounts.inProgressJobCount > 0 && <span>{jobCounts.inProgressJobCount} in Bearbeitung</span>}
          {cancelled > 0 && <span>{cancelled} storniert</span>}
        </div>
      ) : null}
    </div>
  );
}
