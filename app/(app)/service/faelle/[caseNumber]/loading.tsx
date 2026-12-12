import { MountFallback } from '@/components/shared/mount-boundary';
import { ServiceCaseDetailSkeleton } from '@/components/loading-states/service-cases-page-skeleton';

export default function ServiceCaseLoading() {
  return <MountFallback source="route">{<ServiceCaseDetailSkeleton />}</MountFallback>;
}
