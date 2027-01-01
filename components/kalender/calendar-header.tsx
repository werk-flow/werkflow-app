'use client';

import { useState, type ReactNode } from 'react';
import { CalendarPlus, ChevronLeft, ChevronRight } from 'lucide-react';
import { useHydrated } from '@/hooks/use-hydrated';
import { calendarActionLabel, formatDateDisplay, calendarStepLabel } from '@/lib/calendar/header-labels';
import { phoneWeekPeriod } from './board/phone-week-parts';
import { PageHeaderSlot } from '@/components/shared/page-action';
import { CalendarPageHeader, CalendarPhoneActionIcon } from '@/components/shared/calendar-page';
import { Button } from '@/components/ui/button';
import { ManualEntryDialog } from '@/components/manual-entry-dialog';
import { CalendarEntryDialog } from './calendar-entry-dialog';
import type { TimeEntry } from '@/lib/time-tracking/types';
import type { CalendarViewState } from './use-calendar-view-state';

export function CalendarHeader({
  phone,
  viewState,
  isAdminOrManager,
  onManualEntrySuccess,
  onSilentRefresh,
  queue,
  tabs,
  tools,
}: {
  phone: boolean;
  viewState: CalendarViewState;
  isAdminOrManager: boolean;
  onManualEntrySuccess: (entries: TimeEntry[]) => void;
  onSilentRefresh: () => void;
  queue: ReactNode;
  tabs: ReactNode;
  tools: ReactNode;
}) {
  const {
    currentDate,
    view,
    preferences: { horizonWeeks },
  } = viewState;
  const [open, setOpen] = useState(false);
  const hydrated = useHydrated();
  const label = calendarActionLabel(isAdminOrManager);
  const openCreate = () => setOpen(true);
  return (
    <>
      <CalendarPageHeader
        officeWeek={isAdminOrManager && view === 'week'}
        summary={
          <>
            {formatDateDisplay(currentDate, view, horizonWeeks)}
            {view === 'week' && <PageHeaderSlot />}
          </>
        }
        phonePeriod={
          phone && view === 'week'
            ? phoneWeekPeriod(viewState.phoneSelection.date, viewState.todayIso, currentDate, horizonWeeks)
            : formatDateDisplay(currentDate, view, horizonWeeks, true)
        }
        action={
          <Button disabled={!hydrated} onClick={openCreate}>
            <CalendarPlus aria-hidden />
            {label}
          </Button>
        }
        phoneAction={
          <Button disabled={!hydrated} onClick={openCreate} variant="ghost" size="icon" label={label}>
            <CalendarPhoneActionIcon />
          </Button>
        }
        queue={queue}
        tabs={tabs}
        navigation={<CalendarNavigation viewState={viewState} />}
        tools={tools}
      />
      {isAdminOrManager ? (
        <CalendarEntryDialog
          open={open}
          onOpenChange={setOpen}
          preselectedDate={viewState.actionDate}
          onManualEntrySuccess={onManualEntrySuccess}
          onJobSuccess={onSilentRefresh}
        />
      ) : (
        <ManualEntryDialog
          controlledOpen={open}
          onOpenChange={setOpen}
          preselectedDate={viewState.actionDate}
          onSuccess={onManualEntrySuccess}
        />
      )}
    </>
  );
}

function CalendarNavigation({ viewState }: { viewState: CalendarViewState }) {
  const hydrated = useHydrated();
  const {
    view,
    preferences: { horizonWeeks },
    handlePrevious,
    handleToday,
    handleNext,
  } = viewState;
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        label={calendarStepLabel(view, horizonWeeks, -1)}
        className="text-muted-foreground"
        onClick={handlePrevious}
        disabled={!hydrated}
      >
        <ChevronLeft />
      </Button>
      <Button variant="outline" size="sm" onClick={handleToday} disabled={!hydrated}>
        Heute
      </Button>
      <Button
        variant="ghost"
        size="icon"
        label={calendarStepLabel(view, horizonWeeks, 1)}
        className="text-muted-foreground"
        onClick={handleNext}
        disabled={!hydrated}
      >
        <ChevronRight />
      </Button>
    </>
  );
}
