import { MountFallback } from '@/components/shared/mount-boundary';
import { FormCardSkeleton } from '@/components/loading-states/standalone-skeletons';

export default function ResetPasswordLoading() {
  return <MountFallback source="route">{<FormCardSkeleton fields={2} />}</MountFallback>;
}
