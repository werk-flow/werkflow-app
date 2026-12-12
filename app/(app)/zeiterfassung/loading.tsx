import { MountFallback } from '@/components/shared/mount-boundary';
import { ZeiterfassungOverviewSkeleton } from '@/components/loading-states/zeiterfassung-content-skeleton';

export default function ZeiterfassungLoading() {
  return <MountFallback source="route">{<ZeiterfassungOverviewSkeleton />}</MountFallback>;
}
