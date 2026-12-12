import { MountFallback } from '@/components/shared/mount-boundary';
import { SupportFilingPageSkeleton } from '@/components/loading-states/support-page-skeletons';

export default function SupportFilingLoading() {
  return <MountFallback source="route">{<SupportFilingPageSkeleton />}</MountFallback>;
}
