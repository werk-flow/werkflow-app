import { MountFallback } from '@/components/shared/mount-boundary';
import { AuftraegePageSkeleton } from '@/components/loading-states/auftraege-page-skeleton';

export default function AuftraegeLoading() {
  return <MountFallback source="route">{<AuftraegePageSkeleton />}</MountFallback>;
}
