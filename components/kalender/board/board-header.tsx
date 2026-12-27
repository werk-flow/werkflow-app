'use client';

import { useMemo } from 'react';
import { getHolidayContextDays, type OrganizationHolidayCalendar } from '@/lib/personnel/targets';

/** The holiday and closure label per date around the anchor's year, for the header row. */
export function useBoardHeaderLabels(
  anchorIso: string,
  holidays: OrganizationHolidayCalendar,
): ReadonlyMap<string, string> {
  return useMemo(() => {
    const labels = new Map<string, string>();
    const year = Number(anchorIso.slice(0, 4));
    for (const holiday of getHolidayContextDays(holidays, year - 1, year + 1))
      labels.set(holiday.date, holiday.name);
    for (const closure of holidays.closureDays)
      labels.set(closure.closureDate, closure.label ?? 'Betriebsruhe');
    return labels;
  }, [anchorIso, holidays]);
}
