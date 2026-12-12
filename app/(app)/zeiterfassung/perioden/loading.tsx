import { MountFallback } from '@/components/shared/mount-boundary';
import { TimePeriodsSkeleton } from '@/components/loading-states/zeiterfassung-time-account-skeletons';

export default function TimePeriodsLoading() {
  return <MountFallback source="route">{<TimePeriodsSkeleton />}</MountFallback>;
}
