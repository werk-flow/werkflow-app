'use client';

import { useClosureDaysGroup } from '@/components/settings/closure-days-card';
import { useHolidayRegionGroup } from '@/components/settings/holiday-region-card';
import { TimeGroupCard } from '@/components/settings/time-settings-parts';
import { FormGroupBody } from '@/components/shared/form-body';
import type { ClosureDay } from '@/lib/personnel/targets';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { canAdminister } from '@/lib/org/can-administer';

type HolidayCalendarSettingsProps = {
  holidayRegion: string | null;
  closureDays: ClosureDay[];
  role: 'admin' | 'buero' | 'employee';
};

export function HolidayCalendarSettings({ holidayRegion, closureDays, role }: HolidayCalendarSettingsProps) {
  const region = useHolidayRegionGroup({ holidayRegion, canEdit: canAdminister(role) });
  const closures = useClosureDaysGroup({ closureDays, canEdit: canDoOfficeWork(role) });
  return (
    <>
      <TimeGroupCard>
        <FormGroupBody {...region} primary={false} />
      </TimeGroupCard>
      <TimeGroupCard>
        <FormGroupBody {...closures} primary={false} />
      </TimeGroupCard>
    </>
  );
}
