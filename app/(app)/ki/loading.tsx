import { MountFallback } from '@/components/shared/mount-boundary';
import { KiPageSkeleton } from '@/components/loading-states/ki-page-skeleton';

export default function KiLoading() {
  return <MountFallback source="route">{<KiPageSkeleton />}</MountFallback>;
}
