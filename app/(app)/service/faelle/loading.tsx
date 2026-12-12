import { MountFallback } from '@/components/shared/mount-boundary';
import { ServiceCasesPageSkeleton } from '@/components/loading-states/service-cases-page-skeleton';

export default function ServiceCasesLoading() {
  return <MountFallback source="route">{<ServiceCasesPageSkeleton />}</MountFallback>;
}
