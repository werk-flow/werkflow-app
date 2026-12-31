import { Progress } from '@/components/ui/progress';
import { progressJobCount, type countProjectJobs, type DerivedProjectStatus } from '@/lib/jobs/types';
import { CalendarDays, UserRound, Award, MapPin, Package, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { materialLineCount } from '@/components/inventar/job-materials-section';
import { TextLink } from '@/components/ui/text-link';
import { formatGermanDate } from '@/lib/utils';
import type { ProjectDetailSectionProps } from './project-detail-content';
import { PROJECT_READINESS } from '../lifecycle/work-lifecycle-empty';
import { PROJECT_FACTS_GRID, SCHEDULE_LABELS, TrafficLight } from './project-detail-status';
import { SectionTitle } from '@/components/shared/section-title';
import { figureClass } from '@/components/ui/figure';

type OfficeProgress = Pick<
  ProjectDetailSectionProps['content'],
  'project' | 'workLeadPanel' | 'materialSummary'
> & { place: string | null };
type ProjectDetailProgressCardProps = {
  office?: OfficeProgress;
  liveDerivedStatus: DerivedProjectStatus;
  /** Null for an employee, who sees only their own jobs and no project-wide count. */
  jobCounts: ReturnType<typeof countProjectJobs> | null;
};

export function ProjectDetailProgressCard({
  liveDerivedStatus,
  jobCounts,
  office,
}: ProjectDetailProgressCardProps) {
  const total = jobCounts ? progressJobCount(jobCounts) : 0;
  const cancelled = jobCounts?.cancelledJobCount ?? 0;
  return (
    <div className={office ? undefined : 'rounded-lg border bg-panel p-5 sm:p-6'}>
      <div className="flex items-center justify-between">
        <SectionTitle>Fortschritt</SectionTitle>
        <div className="flex items-center gap-2">
          <span className={figureClass('key')}>{liveDerivedStatus.progress}%</span>
          {!office && <TrafficLight status={liveDerivedStatus.trafficLight} />}
        </div>
      </div>
      <Progress
        value={liveDerivedStatus.progress}
        label="Fortschritt des Projekts"
        className={office ? 'mt-3 h-2' : 'mt-4 h-2.5'}
      />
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
      {office && <p className="mt-2 text-action text-muted-foreground">{PROJECT_READINESS}</p>}
      {office && progressFacts(office, liveDerivedStatus.trafficLight)}
    </div>
  );
}

function progressFact(Icon: LucideIcon, value: ReactNode) {
  return (
    <div className="flex items-start gap-1.5">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{value}</span>
    </div>
  );
}
function progressFacts(
  { project, workLeadPanel, place, materialSummary }: OfficeProgress,
  light: DerivedProjectStatus['trafficLight'],
) {
  const start = formatGermanDate(project.plannedStartDate, { empty: 'Start offen' });
  const end = formatGermanDate(project.plannedEndDate, { empty: 'Ende offen' });
  const lead =
    workLeadPanel && workLeadPanel !== 'failed'
      ? (workLeadPanel.current?.name ?? 'Keine Projektleitung')
      : 'Projektleitung nicht verfügbar';
  const lines =
    materialSummary && materialLineCount(materialSummary.directLines.length, materialSummary.jobGroups);
  return (
    <div className={PROJECT_FACTS_GRID + ' text-action wrap-anywhere text-muted-foreground'}>
      {progressFact(CalendarDays, start + ' – ' + end)}
      {progressFact(UserRound, lead)}
      {progressFact(Award, <TextLink href="#qualifikationen">Geplante Qualifikationen</TextLink>)}
      {progressFact(MapPin, place ?? (project.siteId ? 'Einsatzort nicht verfügbar' : 'Kein Einsatzort'))}
      {progressFact(
        Package,
        <TextLink href="#projektmaterial">
          {lines === null
            ? 'Material nicht verfügbar'
            : lines === 1
              ? '1 Materialposition'
              : lines + ' Materialpositionen'}
        </TextLink>,
      )}
      <div className="flex items-center gap-1.5">
        <TrafficLight status={light} />
        {SCHEDULE_LABELS[light]}
      </div>
    </div>
  );
}
