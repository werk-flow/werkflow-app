import { ArrowLeft } from 'lucide-react';

import { OnboardingFormSkeleton } from '@/components/onboarding/onboarding-form-skeleton';
import { JOIN_HEAD } from '@/components/onboarding/onboarding-words';
import { StandaloneFormFooter } from '@/components/shared/standalone-form';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';

export default function JoinOrganizationLoading() {
  return (
    <OnboardingFormSkeleton head={JOIN_HEAD} submit="Beitritt anfragen">
      <StandaloneFormFooter>
        <ButtonSkeleton variant="link" className="mx-auto">
          <ArrowLeft />
          Zurück
        </ButtonSkeleton>
      </StandaloneFormFooter>
    </OnboardingFormSkeleton>
  );
}
