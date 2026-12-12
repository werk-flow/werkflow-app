import { MountFallback } from '@/components/shared/mount-boundary';
import { TimePeriodDetailSkeleton } from '@/components/loading-states/zeiterfassung-time-account-skeletons';

export default function TimePeriodDetailLoading() {
  return <MountFallback source="route">{<TimePeriodDetailSkeleton />}</MountFallback>;
}
