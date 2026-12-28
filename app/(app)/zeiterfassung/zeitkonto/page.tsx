import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { TimeAccountOverviewContent } from '@/components/zeiterfassung/time-account-overview-lists';
import { TimeListRead } from '@/components/zeiterfassung/time-list-read';
import { canAdminister } from '@/lib/org/can-administer';
import { requireAuth } from '@/lib/time-accounts/access';
import {
  getTimeAccountOverview,
  OVERVIEW_EVENT_LIMIT,
  OVERVIEW_PERIOD_LIMIT,
} from '@/lib/time-accounts/overview-queries';

export default async function TimeAccountPage() {
  const [context, overview] = await Promise.all([requireAuth(), getTimeAccountOverview()]);
  return (
    <>
      <LiveRouteRefresh
        tables={[
          'time_accounts',
          'time_account_adjustment_requests',
          'time_account_policies',
          'time_periods',
        ]}
      />
      <TimeListRead
        key={`${context.orgId}:${context.userId}:${context.role}`}
        state={
          overview.success
            ? {
                kind: 'ready',
                content: (
                  <TimeAccountOverviewContent
                    overview={overview.data}
                    isAdmin={canAdminister(context.role)}
                    olderMonths={
                      overview.data.hasMorePeriods
                        ? `Hier stehen die letzten ${OVERVIEW_PERIOD_LIMIT} Monate. Ältere Monate sind im Saldo enthalten.`
                        : ''
                    }
                    olderEvents={
                      overview.data.hasMoreEvents
                        ? `Hier stehen die letzten ${OVERVIEW_EVENT_LIMIT} Kontobewegungen. Ältere Bewegungen sind im Saldo enthalten.`
                        : ''
                    }
                  />
                ),
              }
            : { kind: 'failed', message: 'Dein Zeitkonto konnte nicht geladen werden' }
        }
      />
    </>
  );
}
