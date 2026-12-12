import { MountFallback } from '@/components/shared/mount-boundary';
import { SupportQueuePageSkeleton } from '@/components/loading-states/support-page-skeletons';

export default function SupportQueueLoading() {
  return <MountFallback source="route">{<SupportQueuePageSkeleton />}</MountFallback>;
}
