import { MountFallback } from '@/components/shared/mount-boundary';
import { DashboardPageSkeleton } from '@/components/loading-states/dashboard-page-skeleton';

export default function DashboardLoading() {
  return <MountFallback source="route">{<DashboardPageSkeleton />}</MountFallback>;
}
