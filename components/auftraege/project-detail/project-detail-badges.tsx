import { StatusPill } from '@/components/ui/badge';
import type { DerivedProjectStatus, Project } from '@/lib/jobs/types';
import { projectStatusPills } from '../job-status';
import { TrafficLight } from './project-detail-status';

type ProjectBadgesProps = {
  liveProject: Project;
  liveDerivedStatus: DerivedProjectStatus;
};
export function projectBadges({ liveProject, liveDerivedStatus }: ProjectBadgesProps) {
  return (
    <>
      <StatusPill {...projectStatusPills(liveProject, liveDerivedStatus.statusByJobs).word} />
      <TrafficLight status={liveDerivedStatus.trafficLight} />
    </>
  );
}
