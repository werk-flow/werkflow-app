import { MountFallback } from '@/components/shared/mount-boundary';
import { PrestartTasksSkeleton } from '@/components/loading-states/standalone-skeletons';

export default function PrestartTasksLoading() {
  return <MountFallback source="route">{<PrestartTasksSkeleton />}</MountFallback>;
}
