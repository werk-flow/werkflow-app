import { OnboardingFormSkeleton } from '@/components/onboarding/onboarding-form-skeleton';
import { CREATE_HEAD } from '@/components/onboarding/onboarding-words';

export default function CreateOrganizationLoading() {
  return <OnboardingFormSkeleton head={CREATE_HEAD} submit="Organisation erstellen" />;
}
