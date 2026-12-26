import { useEffect, useState } from 'react';
import { ClockStateProvider } from '@/components/clock-state-provider';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { BannerProvider } from '@/components/ui/banner';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import { ZeiterfassungDashboard } from '@/components/zeiterfassung/zeiterfassung-dashboard';
import { getBusinessWeekDates } from '@/lib/personnel/schedule';
import { EMPTY_HOLIDAY_CALENDAR, resolveDailyTargets } from '@/lib/personnel/targets';
import type { ZeiterfassungOverview } from '@/lib/time-tracking/types';
import {
  buildWeeklyTimeData,
  computeWeekLabel,
  getTodayIndex,
  getWeekBounds,
} from '@/lib/time-tracking/weekly';
import { CLOCK_ORGANIZATION_ID, CLOCK_USER_ID, RUNNING_CLOCK_STATE } from './clock-state-fixture';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

// The absence sections read and write through their own contracts; the overview only places them.
export const VacationSection = (): null => null;
export const SicknessSection = (): null => null;

/** What the page's server read answers once it works: a week without entries, eight hours a working day. */
function readOverview(): ZeiterfassungOverview {
  const { monday } = getWeekBounds();
  const breakPolicy = { ...RUNNING_CLOCK_STATE.breakPolicy, breakPolicyHistory: [], standbyRules: [] };
  const weekTargets = resolveDailyTargets(getBusinessWeekDates(), {
    schedules: [],
    conditions: [],
    calendar: EMPTY_HOLIDAY_CALENDAR,
    employment: { entryDate: null, exitDate: null, earlier: [] },
  });
  return {
    clockState: RUNNING_CLOCK_STATE,
    breakPolicy,
    weekData: buildWeeklyTimeData([], monday, breakPolicy, weekTargets),
    todayIndex: getTodayIndex(),
    weekLabel: computeWeekLabel(monday),
    weekTargets,
  };
}

/** The Zeiterfassung's overview after its server read of the day and the week failed; a route refresh reads again. */
export function ClockOverviewContractFixture() {
  const [overview, setOverview] = useState<ZeiterfassungOverview | null>(null);
  useEffect(() => {
    const read = () => setOverview(readOverview());
    window.addEventListener(ROUTE_REFRESH_EVENT, read);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, read);
  }, []);
  return (
    <BannerProvider>
      <OpenDialogProvider>
        <RealtimeProvider>
          <ClockStateProvider>
            <main>
              <h1>Komponentenverträge</h1>
              <ZeiterfassungDashboard
                organizationId={CLOCK_ORGANIZATION_ID}
                userId={CLOCK_USER_ID}
                initialOverview={overview}
              />
            </main>
          </ClockStateProvider>
        </RealtimeProvider>
      </OpenDialogProvider>
    </BannerProvider>
  );
}
