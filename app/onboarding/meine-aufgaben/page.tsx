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
      <PersonnelOwnActionsSection forceVisible />
    </OnboardingColumn>
  );
}
