import { MountFallback } from '@/components/shared/mount-boundary';
import { MitarbeiterPageSkeleton } from '@/components/loading-states/mitarbeiter-page-skeleton';

export default function MitarbeiterLoading() {
  return <MountFallback source="route">{<MitarbeiterPageSkeleton />}</MountFallback>;
}
