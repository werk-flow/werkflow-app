'use client';

import {
  OnboardingTemplateAction,
  OnboardingTemplates,
} from '@/components/settings/personnel-onboarding-template-settings';
import { PersonnelPage } from '@/components/settings/personnel-settings-parts';
import { ResponsibilitySettings } from '@/components/settings/responsibility-settings';
import { useGroupRead } from '@/hooks/use-group-read';
import { RegionContent } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { canAdminister } from '@/lib/org/can-administer';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { PersonnelOnboardingTemplateSummary } from '@/lib/personnel/lifecycle-rows';
import type { ResponsibilitySettingsData } from '@/lib/responsibilities/server';
import type { OrgRole } from '@/lib/roles';

type PersonnelSettingsProps = {
  organizationId: string;
  role: OrgRole;
  /** Null when the read failed. An employee's page never reads them. */
  templates: PersonnelOnboardingTemplateSummary[] | null;
  /** Null when the read failed. */
  responsibilities: ResponsibilitySettingsData | null;
};

/**
 * Einstellungen → Mitarbeiter: Admin publishes templates and changes the rules, Büro reads both, an employee
 * sees what concerns them. Another organization starts the page anew.
 */
export function PersonnelSettings({
  organizationId,
  role,
  templates,
  responsibilities,
}: PersonnelSettingsProps) {
  return (
    <OrganizationPersonnelSettings
      key={`${organizationId}:${role}`}
      role={role}
      templates={templates}
      responsibilities={responsibilities}
    />
  );
}

function OrganizationPersonnelSettings({
  role,
  templates,
  responsibilities,
}: Omit<PersonnelSettingsProps, 'organizationId'>) {
  const isAdmin = canAdminister(role);
  // Each last read stays mounted through a failed refresh, and an open dialog keeps its draft.
  const { shown, stale } = useGroupRead(responsibilities);
  const list = useGroupRead(templates);
  const rules = shown ? (
    <StaleRegion stale={stale.stale} onRetry={stale.onRetry}>
      <ResponsibilitySettings data={shown} stale={stale} />
    </StaleRegion>
  ) : (
    <RegionContent
      state={{ kind: 'failed', message: 'Die Verantwortlichkeiten konnten nicht geladen werden' }}
    />
  );
  return (
    <PersonnelPage
      primary={
        isAdmin
          ? { kind: 'create', dialog: <OnboardingTemplateAction available={templates !== null} /> }
          : null
      }
      groups={[
        ...(canDoOfficeWork(role)
          ? [
              {
                id: 'templates',
                content: (
                  <StaleRegion stale={list.stale.stale} onRetry={list.stale.onRetry}>
                    <OnboardingTemplates templates={list.shown} isAdmin={isAdmin} />
                  </StaleRegion>
                ),
              },
            ]
          : []),
        { id: 'responsibilities', content: rules },
      ]}
    />
  );
}
