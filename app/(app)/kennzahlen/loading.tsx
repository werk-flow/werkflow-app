import { MountFallback } from '@/components/shared/mount-boundary';
import { KennzahlenPageSkeleton } from '@/components/loading-states/kennzahlen-page-skeleton';

export default function KennzahlenLoading() {
  return <MountFallback source="route">{<KennzahlenPageSkeleton />}</MountFallback>;
}
