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

export function TimeOverviewFixture({ loading }: { loading: boolean }) {
  return loading ? (
    <TimeAccountSkeleton />
  ) : (
    <TimeAccountOverviewContent overview={ACCOUNT} isAdmin={false} />
  );
}
