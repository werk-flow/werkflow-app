import { useEffect, useState } from 'react';

import { HolidayCalendarSettings } from '@/components/settings/holiday-calendar-settings';
import { StandbyAllowanceCard } from '@/components/settings/standby-allowance-card';
import { StandbyRuleCard } from '@/components/settings/standby-rule-card';
import { TimeTrackingSettingsForm } from '@/components/settings/time-tracking-settings-form';
import { PageHeader } from '@/components/shared/page-header';
import { BannerProvider } from '@/components/ui/banner';
import type { OrgRole } from '@/lib/roles';
import type { ClosureDay } from '@/lib/personnel/targets';
import type { StandbyAllowanceSettings } from '@/lib/time-accounts/standby-allowance-read';
import type { TimeTrackingSettingsValues } from '@/lib/time-tracking/break-rule-form';
import type { StandbyRuleSettings } from '@/lib/time-tracking/standby-rule-read';

// Einstellungen → Zeiterfassung with every form of the page. A spec renders a newer read as a refresh would.
type TimeSettingsRead = {
  role: OrgRole;
  breakRule: TimeTrackingSettingsValues;
  standbyRule: StandbyRuleSettings;
  standbyAllowance: StandbyAllowanceSettings;
  holidayRegion: string | null;
  closureDays: ClosureDay[];
};
declare global {
  interface Window {
    uiContractTimeSettings: ((change: Partial<TimeSettingsRead>) => void) | null;
  }
}

const ORGANIZATION_ID = '00000000-0000-4000-8000-0000000000a1';
const READ: TimeSettingsRead = {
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
  const canEdit = read.role === 'admin';
  return (
    <BannerProvider>
      <main>
        <PageHeader title="Komponentenverträge" />
        <TimeTrackingSettingsForm initialSettings={read.breakRule} role={read.role} />
        <StandbyRuleCard settings={read.standbyRule} organizationId={ORGANIZATION_ID} canEdit={canEdit} />
        <StandbyAllowanceCard
          settings={read.standbyAllowance}
          organizationId={ORGANIZATION_ID}
          canEdit={canEdit}
        />
        <HolidayCalendarSettings
          holidayRegion={read.holidayRegion}
          closureDays={read.closureDays}
          role={read.role}
        />
      </main>
    </BannerProvider>
  );
}
