import { MountFallback } from '@/components/shared/mount-boundary';
import { FormCardSkeleton } from '@/components/loading-states/standalone-skeletons';

export default function SignupLoading() {
  return <MountFallback source="route">{<FormCardSkeleton fields={4} footer />}</MountFallback>;
}
