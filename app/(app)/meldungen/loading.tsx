import { MountFallback } from '@/components/shared/mount-boundary';
import { MeldungenPageSkeleton } from '@/components/loading-states/meldungen-page-skeleton';

export default function MeldungenLoading() {
  return <MountFallback source="route">{<MeldungenPageSkeleton />}</MountFallback>;
}
