'use client';

import { CalendarPlus, Send } from 'lucide-react';
import { BOARD_FILTER_LABEL, BOARD_FILTER_WIDTH } from '@/components/kalender/board/board-parts';
import { CalendarViewTabs, MemberFilterLabel } from '@/components/kalender/calendar-view-tabs';
import { KalenderContentSkeleton } from '@/components/loading-states/kalender-content-skeleton';
import { useOrganization } from '@/components/organization/organization-context';
import { CalendarUndatedSkeleton } from '@/components/kalender/calendar-undated-skeleton';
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
import { boardColumns } from '@/lib/calendar/board-layout';
import { calendarActionLabel, formatDateDisplay } from '@/lib/calendar/header-labels';
import { calendarAnchorDate, firstCalendarView } from '@/lib/calendar/navigation';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';

export function KalenderPageSkeleton({ embedded = false }: { embedded?: boolean }) {
  const { activeOrg } = useOrganization();
  const office = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  const view = firstCalendarView(office);
  const hydrated = useHydrated();
  const queue = useCalendarQueue(office, useMediaQuery('(max-width: 639px)'));
  const todayIso = hydrated ? getBusinessTodayIso() : null;
  const columns =
    todayIso === null
      ? undefined
      : boardColumns({ anchorIso: todayIso, horizonWeeks: 1, hideWeekends: false, todayIso });
  return (
    <CalendarQueueContext value={queue}>
      <CalendarPage embedded={embedded}>
        <CalendarHeaderSkeleton office={office} layout={queue.layout} />
        <CalendarColumn>
          {/* The live calendar's own region, so a week wider than the column stays inside it. */}
          <ScrollRegion name="calendar" className="flex-1 overflow-hidden">
            <KalenderContentSkeleton view={view} isAdminOrManager={office} columns={columns} />
          </ScrollRegion>
        </CalendarColumn>
      </CalendarPage>
    </CalendarQueueContext>
  );
}

export function CalendarHeaderSkeleton({ office, layout }: { office: boolean; layout?: 'row' | 'rail' }) {
  const view = firstCalendarView(office);
  const date = calendarAnchorDate(useHydrated() ? getBusinessTodayIso() : '2026-12-16');
  const wide = useMediaQuery('(min-width: 1536px)');
  const actions = (
    <>
      <ButtonSkeleton size="sm" variant="ghost">
        <Send />
        Einsätze
      </ButtonSkeleton>
      <ButtonSkeleton size="sm" variant="link" className="*:px-0">
        0 geparkt
      </ButtonSkeleton>
    </>
  );
  const period = (compact: boolean) => (
    <Skeleton className="w-fit">
      <span className="invisible">{formatDateDisplay(date, view, 1, compact)}</span>
    </Skeleton>
  );
  return (
    <CalendarPageHeader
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
          <div className="space-y-1">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-3 w-32" />
          </div>
        ) : (
          period(true)
        )
      }
      queue={
        office &&
        (layout ? <CalendarUndatedSkeleton layout={layout}>{actions}</CalendarUndatedSkeleton> : actions)
      }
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
              {wide ? <Skeleton className="h-9 w-40" /> : <IconButtonSkeleton className="hidden sm:block" />}
              <ButtonSkeleton variant="outline" className="*:gap-1.5">
                <MemberFilterLabel count={null} />
              </ButtonSkeleton>
            </>
          )}
          <ButtonSkeleton variant="outline" className={BOARD_FILTER_WIDTH}>
            {BOARD_FILTER_LABEL}
          </ButtonSkeleton>
        </>
      }
    />
  );
}
