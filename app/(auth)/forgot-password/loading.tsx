import { MountFallback } from '@/components/shared/mount-boundary';
import { FormCardSkeleton } from '@/components/loading-states/standalone-skeletons';

export default function ForgotPasswordLoading() {
  return <MountFallback source="route">{<FormCardSkeleton fields={1} />}</MountFallback>;
}
