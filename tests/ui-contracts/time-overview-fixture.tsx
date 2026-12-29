import { useEffect, useState } from 'react';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
import { TimePeriodAction } from '@/components/zeiterfassung/time-period-action';
import { TimePeriodList, TimePeriodsSkeleton } from '@/components/zeiterfassung/time-period-list';
import { TimeListFrame } from '@/components/zeiterfassung/time-list-frame';
import {
  TimeAccountOverviewContent,
  TimeAccountSkeleton,
} from '@/components/zeiterfassung/time-account-overview-lists';
import type { TimeAccountOverview } from '@/lib/time-accounts/overview-queries';

const ACCOUNT: TimeAccountOverview = {
  account: { id: 'a', openedOn: '2026-07-01', currentBalanceMinutes: -190 },
  employeeRecordId: 'e',
  hasMorePeriods: false,
  hasMoreEvents: false,
  periods: ['11', '10', '09', '08'].map((month) => ({
    id: month,
    startDate: `2026-${month}-01`,
    endDate: `2026-${month}-30`,
    state: month === '11' ? 'prepared' : 'closed',
    outcome: {
      computed: true,
      targetMinutes: 9600,
      creditedMinutes: 9660,
      periodDeltaMinutes: 60,
      closingBalanceMinutes: 100,
    },
  })),
  events: [
    {
      id: 'p',
      kind: 'payout',
      effectiveDate: '2026-11-15',
      minutes: -60,
      reason: 'Ausgleich für den Bereitschaftsdienst',
    },
  ],
};

/** Finish the read in place so the contract measures the same mounted page. */
function useLoading(initial: boolean) {
  const [loading, setLoading] = useState(initial);
  useEffect(() => {
    const finish = () => setLoading(false);
    window.addEventListener(ROUTE_REFRESH_EVENT, finish);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, finish);
  }, []);
  return loading;
}

export function TimeOverviewFixture() {
  return useLoading(true) ? (
    <TimeAccountSkeleton />
  ) : (
    <TimeAccountOverviewContent overview={ACCOUNT} isAdmin={false} />
  );
}

export function TimePeriodsFixture({ loading, isOffice }: { loading: boolean; isOffice: boolean }) {
  return useLoading(loading) ? (
    <TimePeriodsSkeleton />
  ) : (
    <TimeListFrame>
      <TimePeriodAction initialMonth="2026-11" isOffice={isOffice} />
      <TimePeriodList
        isOffice={isOffice}
        periods={ACCOUNT.periods.map((period) => ({
          ...period,
          employeeCount: 8,
          findingCount: 15,
          blockingCount: 1,
          calculationVersion: 1,
          closeVersion: null,
        }))}
      />
    </TimeListFrame>
  );
}
