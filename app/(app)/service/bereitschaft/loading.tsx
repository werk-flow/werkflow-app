import { MountFallback } from '@/components/shared/mount-boundary';
import { OnCallWeekSkeleton } from '@/components/loading-states/on-call-skeletons';

export default function OnCallLoading() {
  return <MountFallback source="route">{<OnCallWeekSkeleton />}</MountFallback>;
}
