import { MountFallback } from '@/components/shared/mount-boundary';
import { OnboardingChoiceSkeleton } from '@/components/loading-states/standalone-skeletons';

export default function OnboardingStartLoading() {
  return <MountFallback source="route">{<OnboardingChoiceSkeleton />}</MountFallback>;
}
