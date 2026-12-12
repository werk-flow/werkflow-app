import { MountFallback } from '@/components/shared/mount-boundary';
import { OffersPageSkeleton } from '@/components/angebote/offers-skeleton';

export default function OffersLoading() {
  return <MountFallback source="route">{<OffersPageSkeleton />}</MountFallback>;
}
