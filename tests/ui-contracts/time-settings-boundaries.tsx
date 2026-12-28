import { useEffect, useState, type ComponentProps } from 'react';

import { OrganizationProvider } from '@/components/organization/organization-context';
import { TimeSettings } from '@/components/settings/time-settings';
import { PageHeader } from '@/components/shared/page-header';
import { BannerProvider } from '@/components/ui/banner';

// Einstellungen → Zeiterfassung with every form of the page. A spec renders a newer read as a refresh would.
type TimeSettingsRead = ComponentProps<typeof TimeSettings>;
declare global {
  interface Window {
    uiContractTimeSettings: ((change: Partial<TimeSettingsRead>) => void) | null;
  }
}

const ORGANIZATION_ID = '00000000-0000-4000-8000-0000000000a1';
const READ: TimeSettingsRead = {
  organizationId: ORGANIZATION_ID,
  role: 'admin',
  breakRule: {
    breakMode: 'manual',
    autoBreakThresholdMinutes: 360,
    autoBreakDurationMinutes: 30,
    secondStepEnabled: false,
    secondStepThresholdMinutes: 540,
    secondStepDurationMinutes: 45,
  },
  standbyRule: {
    lines: [],
    ruleCount: 0,
    countsToday: false,
    zeitkontoFollowsRule: false,
    today: '2037-03-02',
  },
  standbyAllowance: {
    lines: [
      {
        id: 'allowance',
        effectiveFrom: '2037-01-01',
        value: { amountCents: 15_000, unit: 'week' },
        previousValue: null,
        recordedByName: null,
        recordedAt: '2036-12-20T09:30:00.000Z',
      },
    ],
    ruleCount: 1,
    today: { amountCents: 15_000, unit: 'week' },
    todayDate: '2037-03-02',
  },
  holidayRegion: 'NW',
  closureDays: [
    { id: '00000000-0000-4000-8000-0000000000c1', closureDate: '2020-12-24', label: null },
    { id: '00000000-0000-4000-8000-0000000000c2', closureDate: '2099-12-24', label: 'Betriebsferien' },
  ],
};

export function TimeSettingsContractFixture(): React.JSX.Element {
  const [read, setRead] = useState(READ);
  useEffect(() => {
    window.uiContractTimeSettings = (change) => setRead((current) => ({ ...current, ...change }));
  }, []);
  return (
    <BannerProvider>
      <OrganizationProvider
        initialMemberships={[
          {
            orgId: ORGANIZATION_ID,
            name: 'Musterbetrieb Haustechnik GmbH',
            uniqueCode: ORGANIZATION_ID,
            role: 'admin',
            joinedAt: '2026-09-01T00:00:00Z',
          },
        ]}
        initialActiveOrgId={ORGANIZATION_ID}
        initialActiveOrgCookieNeedsSync={false}
      >
        <main>
          <PageHeader title="Komponentenverträge" />
          <TimeSettings {...read} />
        </main>
      </OrganizationProvider>
    </BannerProvider>
  );
}
