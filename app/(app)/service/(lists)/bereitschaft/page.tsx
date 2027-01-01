import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import { OnCallWeekSkeleton } from '@/components/loading-states/on-call-skeletons';
import { OnCallWeekContent } from '@/components/on-call/on-call-week-content';
import { isValidIsoDate } from '@/lib/calendar/date-range';
import { readOnCallWeek } from '@/lib/on-call/reads';
import { onCallWeek } from '@/lib/on-call/rules';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// The office plans Bereitschaft here (werk-flow/werkflow-planning#469); every
// member sees who is on call on the dashboard, so an employee goes there.
export default function OnCallPage({ searchParams = Promise.resolve({}) }: { searchParams?: SearchParams }) {
  return (
    <Suspense fallback={<OnCallWeekSkeleton />}>
      <OnCallWeek searchParams={searchParams} />
    </Suspense>
  );
}

async function OnCallWeek({ searchParams }: { searchParams: SearchParams }) {
  const { membership } = await resolvePageMembership();
  if (!membership) redirect('/dashboard');
  if (!canDoOfficeWork(membership.role)) redirect('/dashboard');
  const { woche } = await searchParams;
  const day = typeof woche === 'string' && isValidIsoDate(woche) ? woche : null;
  const result = await readOnCallWeek(membership.orgId, day);
  return (
    <OnCallWeekContent
      key={`${membership.orgId}:${day ?? 'current'}`}
      organizationId={membership.orgId}
      monday={onCallWeek(day ?? getBusinessTodayIso()).monday}
      week={result.success ? result.week : null}
    />
  );
}
