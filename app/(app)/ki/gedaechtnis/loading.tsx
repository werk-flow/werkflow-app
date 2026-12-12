import { MountFallback } from '@/components/shared/mount-boundary';
import { KiMemoryPageSkeleton } from '@/components/loading-states/ki-memory-skeleton';

export default function KiMemoryLoading() {
  return <MountFallback source="route">{<KiMemoryPageSkeleton />}</MountFallback>;
}
