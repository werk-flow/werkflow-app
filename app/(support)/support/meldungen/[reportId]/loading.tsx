import { MountFallback } from '@/components/shared/mount-boundary';
import { SupportReportPageSkeleton } from '@/components/loading-states/support-page-skeletons';

export default function SupportReportLoading() {
  return <MountFallback source="route">{<SupportReportPageSkeleton />}</MountFallback>;
}
