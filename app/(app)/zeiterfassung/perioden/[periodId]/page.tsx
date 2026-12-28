import { notFound } from 'next/navigation';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { TimePeriodContent } from '@/components/zeiterfassung/time-period-content';
import { requireAuth } from '@/lib/time-accounts/access';
import { getTimeAccountAccess } from '@/lib/time-accounts/actions';
import { TIME_PERIOD_DETAIL_LIVE_TABLES } from '@/lib/time-accounts/live-tables';
import { getTimePeriodDetail } from '@/lib/time-accounts/queries';

export default async function TimePeriodDetailPage({ params }: { params: Promise<{ periodId: string }> }) {
  const { periodId } = await params;
  const [result, access, context] = await Promise.all([
    getTimePeriodDetail(periodId),
    getTimeAccountAccess(),
    requireAuth(),
  ]);
  if (result.success && !result.data) notFound();
  return (
    <>
      <LiveRouteRefresh tables={TIME_PERIOD_DETAIL_LIVE_TABLES} />
      <TimePeriodContent
        key={[context.orgId, context.userId, context.role, periodId].join('/')}
        read={result.success ? result.data : null}
        access={access}
      />
    </>
  );
}
