import { MountFallback } from '@/components/shared/mount-boundary';
import { KundenPageSkeleton } from '@/components/loading-states/kunden-page-skeleton';

export default function KundenLoading() {
  return <MountFallback source="route">{<KundenPageSkeleton />}</MountFallback>;
}
