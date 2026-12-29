import type { ReactElement } from 'react';
import { redirect } from 'next/navigation';

import { PersonnelSettings } from '@/components/settings/personnel-settings';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { getPersonnelOnboardingTemplates } from '@/lib/personnel/onboarding-actions';
import { getResponsibilitySettingsData } from '@/lib/responsibilities/server';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';

export default async function EmployeesSettingsPage(): Promise<ReactElement> {
  const { membership } = await readSettingsSectionMembership('mitarbeiter');
  // Admin and Büro see the onboarding templates; only Admin publishes one. An employee sees only their
  // own responsibilities, so their page never asks for a read it is refused.
  const [responsibilities, templates] = await Promise.all([
    getResponsibilitySettingsData(),
    canDoOfficeWork(membership.role) ? getPersonnelOnboardingTemplates() : null,
  ]);
  if (!responsibilities.success) {
    if (responsibilities.error === 'not_authenticated') redirect('/login');
    if (responsibilities.error === 'no_active_org') redirect('/dashboard');
  }

  return (
    <PersonnelSettings
      organizationId={membership.orgId}
      role={membership.role}
      templates={templates?.success ? templates.data : null}
      responsibilities={responsibilities.success ? responsibilities.data : null}
    />
  );
}
