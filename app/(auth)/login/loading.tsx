import { MountFallback } from '@/components/shared/mount-boundary';
import { FormCardSkeleton } from '@/components/loading-states/standalone-skeletons';

export default function LoginLoading() {
  return <MountFallback source="route">{<FormCardSkeleton fields={2} footer />}</MountFallback>;
}
