import type { Metadata } from 'next';

import { PersonnelOwnActionsSection } from '@/components/mitarbeiter/personnel-own-actions-section';
import { PrestartColumn } from '@/components/onboarding/prestart-column';

export const metadata: Metadata = {
  title: 'Meine Onboardingaufgaben - WerkFlow',
};

export default function PersonnelPrestartPage() {
  return (
    <PrestartColumn>
      <PersonnelOwnActionsSection forceVisible />
    </PrestartColumn>
  );
}
