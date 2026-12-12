import { Suspense } from '@/components/shared/mount-boundary';

import { resolvePageMembership } from '@/lib/org/page-context';
import { calendarDateFromQuery } from '@/lib/calendar/date-range';
import { readCalendarPage } from '@/components/kalender/calendar-page-read';
import { CalendarContainer } from '@/components/kalender/calendar-container';
import { CalendarReadError } from '@/components/kalender/calendar-read-error';
import { KalenderPageSkeleton } from '@/components/loading-states/kalender-page-skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import type { OrgRole } from '@/lib/roles';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';

async function KalenderData({
  searchParams,
  ...scope
}: {
  activeOrgId: string;
  userId: string;
  currentUserRole: OrgRole;
  searchParams: Promise<{ date?: string | string[] }>;
}) {
  const businessDate = calendarDateFromQuery((await searchParams).date, getBusinessTodayIso());
  const read = await readCalendarPage({ ...scope, businessDate });
  return read.kind === 'ready' ? (
    <CalendarContainer {...read.props} />
  ) : (
    <CalendarReadError kind={read.kind} />
  );
}

export default async function KalenderPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string | string[] }>;
}) {
  const { user, membership } = await resolvePageMembership();

  if (!membership) {
    return (
      <PageShell>
        <PageHeader title="Kalender" />
        <PageBody>
          <p className="text-muted-foreground">Bitte wähle zuerst eine Organisation aus.</p>
        </PageBody>
      </PageShell>
    );
  }

  // CalendarContainer renders the page shell itself: its header carries the
  // date navigation and the create action, which are bound to client state.
  return (
    <Suspense fallback={<KalenderPageSkeleton />}>
      <KalenderData
        searchParams={searchParams}
        activeOrgId={membership.orgId}
        userId={user.id}
        currentUserRole={membership.role}
      />
    </Suspense>
  );
}
