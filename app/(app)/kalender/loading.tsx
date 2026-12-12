import { MountFallback } from '@/components/shared/mount-boundary';
import { KalenderPageSkeleton } from '@/components/loading-states/kalender-page-skeleton';

export default function KalenderLoading() {
  return <MountFallback source="route">{<KalenderPageSkeleton />}</MountFallback>;
}
