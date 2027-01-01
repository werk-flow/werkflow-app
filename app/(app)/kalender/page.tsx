import { Suspense } from 'react';

import { resolvePageMembership } from '@/lib/org/page-context';
import { calendarDateFromQuery } from '@/lib/calendar/date-range';
import { readCalendarPage } from '@/components/kalender/calendar-page-read';
import { CalendarContainer } from '@/components/kalender/calendar-container';
import { CalendarReadError } from '@/components/kalender/calendar-read-error';
import { KalenderPageSkeleton } from '@/components/loading-states/kalender-page-skeleton';
import { CalendarNotice } from '@/components/shared/calendar-page';
import { EmptyState } from '@/components/ui/empty-state';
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
  if (read.kind !== 'ready') return <CalendarReadError kind={read.kind} />;
  const { props } = read;
  return (
    <CalendarContainer
      organizationId={props.organizationId}
      currentUserId={props.currentUserId}
      currentUserRole={props.currentUserRole}
      isAdminOrManager={props.isAdminOrManager}
      members={props.members}
      organizationSettings={props.organizationSettings}
      holidayCalendar={props.holidayCalendar}
      initialData={props.initialData}
      initialDate={props.initialDate}
      initialPreferences={props.initialPreferences}
      initialView={props.initialView}
    />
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
      <CalendarNotice>
        <EmptyState
          title="Keine Organisation ausgewählt"
          reason="Der Kalender gehört zu einer Organisation."
          nextStep="Bitte wähle zuerst eine Organisation aus."
        />
      </CalendarNotice>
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
