'use client';

import { ClosureDaysCard } from '@/components/settings/closure-days-card';
import { HolidayRegionCard } from '@/components/settings/holiday-region-card';
import type { ClosureDay } from '@/lib/personnel/targets';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { canAdminister } from '@/lib/org/can-administer';

type HolidayCalendarSettingsProps = {
  holidayRegion: string | null;
  closureDays: ClosureDay[];
  role: 'admin' | 'buero' | 'employee';
};

export function HolidayCalendarSettings({ holidayRegion, closureDays, role }: HolidayCalendarSettingsProps) {
  const canEditRegion = canAdminister(role);
  const canEditClosureDays = canDoOfficeWork(role);

  return (
    <>
      <HolidayRegionCard holidayRegion={holidayRegion} canEditRegion={canEditRegion} />

      <ClosureDaysCard closureDays={closureDays} canEditClosureDays={canEditClosureDays} />
    </>
  );
}
