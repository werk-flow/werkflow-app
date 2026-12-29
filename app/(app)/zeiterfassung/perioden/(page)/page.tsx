import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { TimeListFrame } from '@/components/zeiterfassung/time-list-frame';
import { TimeListRead } from '@/components/zeiterfassung/time-list-read';
import { TimePeriodAction } from '@/components/zeiterfassung/time-period-action';
import { TimePeriodList } from '@/components/zeiterfassung/time-period-list';
import { requireAuth } from '@/lib/time-accounts/access';
import { getTimeAccountAccess } from '@/lib/time-accounts/actions';
import { addLocalMonthsClamped, getBusinessTodayIso } from '@werkflow/domain/berlin';
import { getTimePeriods } from '@/lib/time-accounts/queries';
import { TIME_PERIOD_LIST_LIVE_TABLES } from '@/lib/time-accounts/live-tables';

/** The Berlin month before the current one, `YYYY-MM`: the period an office closes next. */
function defaultMonth(): string {
  return addLocalMonthsClamped(`${getBusinessTodayIso().slice(0, 7)}-01`, -1).slice(0, 7);
}

export default async function TimePeriodsPage() {
  const [periods, access, context] = await Promise.all([
    getTimePeriods(),
    getTimeAccountAccess(),
    requireAuth(),
  ]);
  const denied = !access.canManage && !access.managementReadFailed;
  const key = [context.orgId, context.userId, context.role].join('/');
  return (
    <>
      <LiveRouteRefresh tables={[...TIME_PERIOD_LIST_LIVE_TABLES, 'time_sessions']} />
      {denied ? (
        <p className="text-sm text-muted-foreground">
          Diese Übersicht ist für Büro- und Freigaberollen bestimmt.
        </p>
      ) : (
        <TimeListFrame>
          <TimePeriodAction key={key} initialMonth={defaultMonth()} isOffice={access.isOffice} />
          <TimeListRead
            key={`results-${key}`}
            state={
              access.canManage && periods.success
                ? {
                    kind: 'ready',
                    content: <TimePeriodList periods={periods.data} isOffice={access.isOffice} />,
                  }
                : { kind: 'failed', message: 'Die Perioden konnten nicht geladen werden' }
            }
          />
        </TimeListFrame>
      )}
    </>
  );
}
