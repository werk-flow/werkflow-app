import { MountFallback } from '@/components/shared/mount-boundary';
import { TimeAccountSkeleton } from '@/components/loading-states/zeiterfassung-time-account-skeletons';

export default function TimeAccountLoading() {
  return <MountFallback source="route">{<TimeAccountSkeleton />}</MountFallback>;
}
