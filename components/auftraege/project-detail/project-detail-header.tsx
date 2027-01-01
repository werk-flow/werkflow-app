'use client';

import { DetailPageHeader } from '@/components/shared/detail-page-header';
import { StatusPill } from '@/components/ui/badge';
import type { DerivedProjectStatus, Project } from '@/lib/jobs/types';
import { projectStatusPills } from '../job-status';
import { TrafficLight } from './project-detail-status';

type ProjectDetailHeaderProps = {
  liveProject: Project;
  liveDerivedStatus: DerivedProjectStatus;
};
export function projectBadges({ liveProject, liveDerivedStatus }: ProjectDetailHeaderProps) {
  return (
    <>
      <StatusPill {...projectStatusPills(liveProject, liveDerivedStatus.statusByJobs).word} />
      <TrafficLight status={liveDerivedStatus.trafficLight} />
    </>
  );
}
export function ProjectDetailHeader(props: ProjectDetailHeaderProps) {
  const { liveProject } = props;
  return (
    <DetailPageHeader
      breadcrumbs={[
        { label: 'Aufträge', href: '/auftraege' },
        { label: liveProject.projectNumber ?? 'Projekt' },
      ]}
      title={liveProject.name}
      badges={projectBadges(props)}
    />
  );
}
