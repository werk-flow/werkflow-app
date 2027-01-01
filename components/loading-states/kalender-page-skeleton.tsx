'use client';

import { CalendarPlus } from 'lucide-react';
import {
  BOARD_FILTER_LABEL,
  BoardFilterSlot,
  BoardSearchSkeleton,
} from '@/components/kalender/board/board-parts';
import { phoneWeekPeriod } from '@/components/kalender/board/phone-week-parts';
import { CalendarViewTabs, MemberFilterLabel } from '@/components/kalender/calendar-view-tabs';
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
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { ScrollRegion } from '@/components/ui/scroll-region';
import { Skeleton } from '@/components/ui/skeleton';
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
          {/* The live calendar's own region, so a week wider than the column stays inside it. */}
          <ScrollRegion name="calendar" className="flex-1 overflow-hidden">
            {/* Only the scoped page read knows the saved horizon and weekend setting. */}
            <KalenderContentSkeleton view={view} isAdminOrManager={office} />
          </ScrollRegion>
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
    <Skeleton className="w-fit">
      <span className="invisible">{formatDateDisplay(date, view, 1, compact)}</span>
    </Skeleton>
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
      phonePeriod={
        view === 'week' ? (
          <Skeleton className="w-fit">
            {/* The period itself, unseen, so it takes a third line exactly where the real one does. */}
            <div className="invisible">{phoneWeekPeriod(today, today, date, 1)}</div>
          </Skeleton>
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
              <ButtonSkeleton variant="outline" buttonClassName="gap-1.5">
                <MemberFilterLabel count={null} />
              </ButtonSkeleton>
            </>
          )}
          <BoardFilterSlot>
            <ButtonSkeleton variant="outline" className="w-full">
              {BOARD_FILTER_LABEL}
            </ButtonSkeleton>
          </BoardFilterSlot>
        </>
      }
    />
  );
}
