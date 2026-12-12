import { MountFallback } from '@/components/shared/mount-boundary';
import { KiMemorySkeleton } from '@/components/loading-states/ki-memory-skeleton';

export default function KiOrganizationMemoryLoading() {
  return <MountFallback source="route">{<KiMemorySkeleton />}</MountFallback>;
}
