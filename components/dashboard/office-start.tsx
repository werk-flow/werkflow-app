'use client';

import type { ReactNode } from 'react';
import dynamic from 'next/dynamic';

import { useLiveAttentionOverview } from '@/components/aufgaben/use-aufgaben-overview';
import type { CalendarPageRead } from '@/components/kalender/calendar-page-read';
import { EmbeddedCalendarContext } from '@/components/kalender/embedded-calendar-context';
import { useOrganization } from '@/components/organization/organization-context';
import { KalenderPageSkeleton } from '@/components/loading-states/kalender-page-skeleton';
import { OfficeStartPageSkeleton } from '@/components/loading-states/office-start-page-skeleton';
import { OfficeStartSkeleton } from '@/components/loading-states/office-start-skeleton';
import { OnCallNowCard } from '@/components/on-call/on-call-now-card';
import { groupOfficeStartTasks } from '@/lib/attention/task-sections';
import { OfficeStartView } from './office-start-sections';

// Only Büro and Admin render these: in their own chunks, the page's client
// references, which every clock action's render sends, stay as they are for
// the field worker, whose start page shares the route.
const OfficeStartLayout = dynamic(
  () => import('./office-start-layout').then((mod) => mod.OfficeStartLayout),
  { loading: () => <OfficeStartPageSkeleton /> },
);
const LazyCalendarFromRead = dynamic(
  () => import('@/components/kalender/calendar-from-read').then((mod) => mod.CalendarFromRead),
  { loading: () => <KalenderPageSkeleton embedded /> },
);
const OwnerStartView = dynamic(() => import('./owner-start').then((mod) => mod.OwnerStartView), {
  loading: () => <OfficeStartSkeleton />,
});

/** The office's calendar on the start page, from the same read as `/kalender`, inside the start page's body. */
export function OfficeStartCalendar({ read }: { read: CalendarPageRead }) {
  return (
    <EmbeddedCalendarContext value>
      <LazyCalendarFromRead read={read} />
    </EmbeddedCalendarContext>
  );
}

/**
 * The start page of Büro and Admin: the calendar, and beside it
 * „Bereitschaft jetzt“ as every role sees it, then what needs them now (the
 * Aufgaben sections without personnel approvals, each with its count and
 * first items). Between the two, Admin sees what needs the owner's decision,
 * from the same read. The tasks read in the browser, because every clock
 * action renders the dashboard's server component again.
 */
export function OfficeStart({ calendar }: { calendar: ReactNode }) {
  const { activeOrg } = useOrganization();
  const attention = useLiveAttentionOverview();
  const taskCount = attention.data
    ? groupOfficeStartTasks(attention.data.tasks).reduce((count, section) => count + section.tasks.length, 0)
    : null;
  return (
    <OfficeStartLayout
      calendar={calendar}
      taskCount={taskCount}
      tasks={
        <div className="mx-auto max-w-3xl space-y-6">
          <OnCallNowCard />
          {activeOrg?.role === 'admin' && <OwnerStartView attention={attention} />}
          <OfficeStartView attention={attention} />
        </div>
      }
    />
  );
}
