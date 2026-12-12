import { MountFallback } from '@/components/shared/mount-boundary';
import { QualifikationenPageSkeleton } from '@/components/loading-states/qualifikationen-page-skeleton';

export default function QualificationsLoading() {
  return <MountFallback source="route">{<QualifikationenPageSkeleton />}</MountFallback>;
}
