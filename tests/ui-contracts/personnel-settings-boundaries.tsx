import { useEffect, useState } from 'react';

import { OrganizationProvider } from '@/components/organization/organization-context';
import { PersonnelSettingsSkeleton } from '@/components/loading-states/personnel-settings-skeleton';
import { PersonnelSettings } from '@/components/settings/personnel-settings';
import { BannerProvider } from '@/components/ui/banner';
import type { PersonnelOnboardingTemplateSummary } from '@/lib/personnel/lifecycle-rows';
import type { ResponsibilitySettingsData } from '@/lib/responsibilities/server';
import type { EffectiveResponsibility } from '@/lib/responsibilities/resolution';
import type { OrgRole } from '@/lib/roles';

// Einstellungen → Mitarbeiter with every group of the page. A spec renders a newer read as a refresh would.
type PersonnelSettingsRead = {
  visit: number;
  role: OrgRole;
  /** Null when its read failed. */
  data: ResponsibilitySettingsData | null;
  templates: PersonnelOnboardingTemplateSummary[] | null;
};
declare global {
  interface Window {
    uiContractPersonnelLoading?: boolean;
    uiContractPersonnelSettings:
      | ((change: {
          templates?: PersonnelSettingsRead['templates'];
          data?: Partial<ResponsibilitySettingsData> | null;
          /** One responsibility's rule as somebody else saved it. */
          rule?: EffectiveResponsibility;
          /** Mounts the page anew with this read, as a first visit. */
          anew?: boolean;
        }) => void)
      | null;
  }
}

const id = (digits: string) => `00000000-0000-4000-8000-0000000000${digits}`;
const ORGANIZATION_ID = id('a1');
const person = (digits: string, firstName: string, lastName: string, role: OrgRole) => ({
  employeeRecordId: id(digits),
  userId: id(digits),
  firstName,
  lastName,
  email: null,
  role,
});
const byRole = (digits: string, role: 'admin' | 'buero') =>
  ({
    employeeRecordId: id(digits),
    userId: id(digits),
    isLastingHolder: true,
    source: { kind: 'role_default', configurationId: null, role },
  }) as const;
const standard = {
  configurationId: null,
  mode: 'role_default',
  holders: [byRole('b1', 'admin'), byRole('b2', 'buero')],
} as const;
const effective = (responsibility: EffectiveResponsibility['responsibility']): EffectiveResponsibility => ({
  responsibility,
  ...standard,
  holders: [...standard.holders],
});

const DATA: ResponsibilitySettingsData = {
  nextHolderAccessChangeAt: null,
  organizationId: ORGANIZATION_ID,
  currentUserId: id('b1'),
  currentUserRole: 'admin',
  currentEmployeeRecordId: id('b1'),
  isOwner: true,
  businessDate: '2037-03-02',
  people: [
    person('b1', 'Ada', 'Admin', 'admin'),
    person('b2', 'Berta', 'Büro', 'buero'),
    person('b3', 'Emil', 'Einsatz', 'employee'),
  ],
  configurations: [],
  delegations: [],
  effective: {
    time_approval: effective('time_approval'),
    leave_approval: effective('leave_approval'),
    work_artifact_approval: effective('work_artifact_approval'),
    work_handover_review: effective('work_handover_review'),
  },
  substituteAbsences: null,
};

const withRule = (
  data: ResponsibilitySettingsData,
  rule: EffectiveResponsibility | undefined,
): ResponsibilitySettingsData =>
  rule ? { ...data, effective: { ...data.effective, [rule.responsibility]: rule } } : data;

export function PersonnelSettingsContractFixture(): React.JSX.Element {
  const [{ visit, role, data, templates }, setRead] = useState<PersonnelSettingsRead>({
    visit: 0,
    role: 'admin',
    data: DATA,
    templates: [],
  });
  useEffect(() => {
    window.uiContractPersonnelSettings = (change) =>
      setRead((current) => ({
        visit: current.visit + (change.anew ? 1 : 0),
        role: change.data?.currentUserRole ?? current.role,
        templates: change.templates === undefined ? current.templates : change.templates,
        // A change that names no responsibilities keeps their last read, also a failed one.
        data:
          change.data === null || (current.data === null && !change.data && !change.rule)
            ? null
            : withRule({ ...(current.data ?? DATA), ...change.data }, change.rule),
      }));
  }, []);
  return (
    <BannerProvider>
      <OrganizationProvider
        key={role}
        initialMemberships={[
          {
            orgId: ORGANIZATION_ID,
            name: 'Musterbetrieb Haustechnik GmbH',
            uniqueCode: ORGANIZATION_ID,
            role,
            joinedAt: '2026-09-01T00:00:00Z',
          },
        ]}
        initialActiveOrgId={ORGANIZATION_ID}
        initialActiveOrgCookieNeedsSync={false}
      >
        <main style={{ height: '100dvh' }}>
          {window.uiContractPersonnelLoading ? (
            <PersonnelSettingsSkeleton />
          ) : (
            <PersonnelSettings
              key={visit}
              organizationId={ORGANIZATION_ID}
              role={role}
              templates={role === 'employee' ? null : templates}
              responsibilities={data}
            />
          )}
        </main>
      </OrganizationProvider>
    </BannerProvider>
  );
}
