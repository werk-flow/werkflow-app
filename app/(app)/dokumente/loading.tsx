import { MountFallback } from '@/components/shared/mount-boundary';
import { DokumentePageSkeleton } from '@/components/loading-states/dokumente-page-skeleton';

export default function DokumenteLoading() {
  return <MountFallback source="route">{<DokumentePageSkeleton />}</MountFallback>;
}
