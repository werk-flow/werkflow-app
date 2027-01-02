import { Suspense } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ChartColumn } from 'lucide-react';

import { resolveActiveOrgId } from '@/lib/org/cookies';
import { getCachedUser, getCachedMemberCount, getCachedMemberships } from '@/lib/data/cached';
import { UrlFlashBanner } from '@/components/ui/banner';
import { KindIcon } from '@/components/ui/kind-icon';
import { DashboardCards } from '@/components/dashboard/dashboard-cards';
import { OfficeGreeting } from '@/components/dashboard/office-greeting';
import { OfficeStart, OfficeStartCalendar } from '@/components/dashboard/office-start';
import { WeeklyFiguresFrame } from '@/components/dashboard/weekly-figures-frame';
import { WorkerStart } from '@/components/dashboard/worker-start';
import { DashboardContentSkeleton } from '@/components/loading-states/dashboard-content-skeleton';
import { KalenderPageSkeleton } from '@/components/loading-states/kalender-page-skeleton';
import { readCalendarPage } from '@/components/kalender/calendar-page-read';
import { CalendarReadError } from '@/components/kalender/calendar-read-error';
import { OfficeStartPanesSkeleton } from '@/components/loading-states/office-start-page-skeleton';
import { ListDayPage } from '@/components/shared/list-day-page';
import { ListPanesPage, ListPanesPlain } from '@/components/shared/list-panes';
import { RoleName } from '@/components/sidebar/role-name';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { canAdminister } from '@/lib/org/can-administer';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { type OrgRole } from '@/lib/roles';
import { greetingWords } from '@/lib/ui/greeting';

async function DashboardData({ activeOrgId }: { activeOrgId: string | null }) {
  if (!activeOrgId) return <DashboardCards initialMemberCount={null} />;
  // The reader logged a failure and cached nothing; the card shows the failure with a retry.
  const memberCount = await getCachedMemberCount(activeOrgId).catch(() => null);

  // „Bereitschaft jetzt“ reads in the browser: the clock actions render this page again and change no shift.
  return <DashboardCards initialMemberCount={memberCount} />;
}

/** The confirmations a redirect to the start page carries, for every role. */
function FlashBanners() {
  return (
    <>
      <Suspense fallback={null}>
        <UrlFlashBanner
          paramKey="joined"
          messageTemplate="Du wurdest erfolgreich zu dieser Organisation hinzugefügt."
        />
      </Suspense>
      <Suspense fallback={null}>
        <UrlFlashBanner paramKey="created" messageTemplate="Organisation erstellt — Du bist jetzt Admin." />
      </Suspense>
      <Suspense fallback={null}>
        <UrlFlashBanner
          paramKey="already_member"
          messageTemplate="Du bist bereits Teil dieser Organisation."
          variant="info"
        />
      </Suspense>
      <Suspense fallback={null}>
        <UrlFlashBanner
          paramKey="org_deleted"
          messageTemplate="Die Organisation wurde erfolgreich gelöscht."
        />
      </Suspense>
    </>
  );
}

/**
 * The office's calendar, read on the server like `/kalender`: the start page
 * opens on the day's plan. A clock action renders it again, as on `/kalender`.
 */
async function OfficeCalendarData({
  activeOrgId,
  userId,
  role,
}: {
  activeOrgId: string;
  userId: string;
  role: OrgRole;
}) {
  const read = await readCalendarPage({
    activeOrgId,
    userId,
    currentUserRole: role,
    businessDate: getBusinessTodayIso(),
  });
  return read.kind === 'ready' ? (
    <OfficeStartCalendar calendar={read.props} fallback={<KalenderPageSkeleton embedded />} />
  ) : (
    <CalendarReadError kind={read.kind} embedded />
  );
}

export default async function DashboardPage() {
  const [
    {
      data: { user },
    },
    cookieStore,
  ] = await Promise.all([getCachedUser(), cookies()]);

  if (!user) {
    redirect('/login');
  }

  const [activeOrgId, memberships] = await Promise.all([
    resolveActiveOrgId(cookieStore, user.id),
    getCachedMemberships(user.id),
  ]);
  const role = memberships.find((entry) => entry.orgId === activeOrgId)?.role;
  // The start page of every role: a field worker's phone refreshes the day it keeps for signal loss here
  // (WorkerStart). Only the gate is rendered here; the refresh takes person and organization from the client contexts.
  const keepsToday = role === 'employee';

  if (activeOrgId && role && canDoOfficeWork(role)) {
    return (
      <ListPanesPage title={<OfficeGreeting words={greetingWords(new Date())} />}>
        <FlashBanners />
        <OfficeStart
          figuresIcon={canAdminister(role) && <KindIcon action={ChartColumn} />}
          fallback={<OfficeStartPanesSkeleton figures={canAdminister(role) && <WeeklyFiguresFrame />} />}
          calendar={
            <Suspense fallback={<KalenderPageSkeleton embedded />}>
              <OfficeCalendarData activeOrgId={activeOrgId} userId={user.id} role={role} />
            </Suspense>
          }
        />
      </ListPanesPage>
    );
  }

  if (keepsToday) {
    return (
      <ListDayPage title={<RoleName href="/dashboard" />}>
        <FlashBanners />
        <WorkerStart />
      </ListDayPage>
    );
  }

  return (
    <ListPanesPage title={<RoleName href="/dashboard" />}>
      <FlashBanners />
      <ListPanesPlain>
        <Suspense fallback={<DashboardContentSkeleton />}>
          <DashboardData activeOrgId={activeOrgId} />
        </Suspense>
      </ListPanesPlain>
    </ListPanesPage>
  );
}
