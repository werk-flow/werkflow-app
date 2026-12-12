import { MountFallback } from '@/components/shared/mount-boundary';
import { OfferDetailSkeleton } from '@/components/angebote/offers-skeleton';

export default function OfferLoading() {
  return <MountFallback source="route">{<OfferDetailSkeleton />}</MountFallback>;
}
