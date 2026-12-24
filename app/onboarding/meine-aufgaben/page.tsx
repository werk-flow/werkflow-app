import type { Metadata } from 'next';

import { PersonnelOwnActionsSection } from '@/components/mitarbeiter/personnel-own-actions-section';
import { OnboardingColumn } from '@/components/onboarding/onboarding-column';
import { PRESTART_HEAD } from '@/components/onboarding/onboarding-words';

export const metadata: Metadata = {
  title: 'Meine Onboardingaufgaben - WerkFlow',
};

export default function PersonnelPrestartPage() {
  return (
    <OnboardingColumn head={PRESTART_HEAD}>
      {/* The section's loading view is this high, so the centered column does not shrink when little follows. */}
      <div className="min-h-117.5 sm:min-h-75 md:min-h-61.5">
        <PersonnelOwnActionsSection forceVisible />
      </div>
    </OnboardingColumn>
  );
}
