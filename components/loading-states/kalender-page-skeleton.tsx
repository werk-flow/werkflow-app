'use client';

import { CalendarPlus } from 'lucide-react';
import {
  BoardFilterSkeleton,
  BoardMemberFilterSkeleton,
  BoardSearchSkeleton,
} from '@/components/kalender/board/board-parts';
import { phoneWeekPeriod } from '@/components/kalender/board/phone-week-parts';
import { CalendarViewTabs } from '@/components/kalender/calendar-view-tabs';
import { KalenderContentSkeleton } from '@/components/loading-states/kalender-content-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import {
  CalendarPanelSkeleton,
  CalendarUndatedSkeleton,
} from '@/components/kalender/calendar-undated-skeleton';
import {
  CalendarPage,
  CalendarColumn,
  CalendarPageHeader,
  CalendarQueueContext,
  useCalendarQueue,
} from '@/components/shared/calendar-page';
import { CalendarPaneSkeleton } from '@/components/shared/calendar-page-skeleton';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { SkeletonWords } from '@/components/ui/skeleton';
import { useHydrated } from '@/hooks/use-hydrated';
import { useMediaQuery } from '@/hooks/use-media-query';
import { calendarActionLabel, formatDateDisplay } from '@/lib/calendar/header-labels';
import { calendarAnchorDate, firstCalendarView } from '@/lib/calendar/navigation';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';

export function KalenderPageSkeleton({ embedded = false }: { embedded?: boolean }) {
  const { activeOrg } = useOrganization();
  const office = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  const view = firstCalendarView(office);
  const queue = useCalendarQueue(office, useMediaQuery('(max-width: 639px)'));
  return (
    <CalendarQueueContext value={queue}>
      <CalendarPage embedded={embedded}>
        <CalendarHeaderSkeleton office={office} layout={queue.layout} />
        <CalendarColumn>
          <CalendarPaneSkeleton>
            {/* Only the scoped page read knows the saved horizon and weekend setting. */}
            <KalenderContentSkeleton view={view} isAdminOrManager={office} />
          </CalendarPaneSkeleton>
        </CalendarColumn>
      </CalendarPage>
    </CalendarQueueContext>
  );
}

export function CalendarHeaderSkeleton({ office, layout }: { office: boolean; layout?: 'row' | 'rail' }) {
  const view = firstCalendarView(office);
  const today = useHydrated() ? getBusinessTodayIso() : '2026-12-16';
  const date = calendarAnchorDate(today);
  const period = (compact: boolean) => (
    <SkeletonWords>{formatDateDisplay(date, view, 1, compact)}</SkeletonWords>
  );
  return (
    <CalendarPageHeader
      officeWeek={office}
      action={
        <ButtonSkeleton>
          <CalendarPlus />
          {calendarActionLabel(office)}
        </ButtonSkeleton>
      }
      phoneAction={<IconButtonSkeleton />}
      summary={period(false)}
      // The week's own period, unseen, so it takes a third line exactly where the real one does.
      phonePeriod={
        view === 'week' ? (
          <SkeletonWords>{phoneWeekPeriod(today, today, date, 1)}</SkeletonWords>
        ) : (
          period(true)
        )
      }
      queue={office && (layout ? <CalendarUndatedSkeleton layout={layout} /> : <CalendarPanelSkeleton />)}
      tabs={<CalendarViewTabs loading />}
      navigation={
        <>
          <IconButtonSkeleton />
          <ButtonSkeleton variant="outline" size="sm">
            Heute
          </ButtonSkeleton>
          <IconButtonSkeleton />
        </>
      }
      tools={
        <>
          {office && (
            <>
              <BoardSearchSkeleton />
              <BoardMemberFilterSkeleton />
            </>
          )}
          <BoardFilterSkeleton />
        </>
      }
    />
  );
}
