import { MountFallback } from '@/components/shared/mount-boundary';
import { MaintenancePageSkeleton } from '@/components/loading-states/maintenance-page-skeleton';

export default function MaintenanceLoading() {
  return <MountFallback source="route">{<MaintenancePageSkeleton />}</MountFallback>;
}
