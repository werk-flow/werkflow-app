import { MountFallback } from '@/components/shared/mount-boundary';
import { AnfragenPageSkeleton } from '@/components/loading-states/anfragen-page-skeleton';

export default function AnfragenLoading() {
  return <MountFallback source="route">{<AnfragenPageSkeleton />}</MountFallback>;
}
