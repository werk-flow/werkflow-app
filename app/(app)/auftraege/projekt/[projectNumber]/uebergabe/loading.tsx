import { MountFallback } from '@/components/shared/mount-boundary';
import { WorkHandoverPageSkeleton } from '@/components/loading-states/work-handover-page-skeleton';

export default function ProjectHandoverLoading() {
  return <MountFallback source="route">{<WorkHandoverPageSkeleton />}</MountFallback>;
}
