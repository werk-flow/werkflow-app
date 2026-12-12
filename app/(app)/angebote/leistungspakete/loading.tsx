import { MountFallback } from '@/components/shared/mount-boundary';
import { PackagePageSkeleton } from '@/components/angebote/leistungspakete/leistungspakete-skeleton';

export default function LeistungspaketeLoading() {
  return <MountFallback source="route">{<PackagePageSkeleton />}</MountFallback>;
}
