'use client';

import { useState, type ReactNode, type RefObject } from 'react';
import { CalendarPlus, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useHydrated } from '@/hooks/use-hydrated';
import { calendarActionLabel, formatDateDisplay, calendarStepLabel } from '@/lib/calendar/header-labels';
import { PageHeaderSlot } from '@/components/shared/page-action';
import { CalendarPageHeader } from '@/components/shared/calendar-page';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { ManualEntryDialog } from '@/components/manual-entry-dialog';
import { CalendarEntryDialog } from './calendar-entry-dialog';
import type { TimeEntry } from '@/lib/time-tracking/types';
import type { CalendarViewState } from './use-calendar-view-state';

export function CalendarHeader({
  viewState,
  isAdminOrManager,
  onManualEntrySuccess,
  onSilentRefresh,
  calendarHeaderRef,
  queue,
  tabs,
  tools,
  retry,
}: {
  viewState: CalendarViewState;
  isAdminOrManager: boolean;
  onManualEntrySuccess: (entries: TimeEntry[]) => void;
  onSilentRefresh: () => void;
  calendarHeaderRef: RefObject<HTMLDivElement | null>;
  queue: ReactNode;
  tabs: ReactNode;
  tools: ReactNode;
  retry: (() => Promise<void>) | null;
}) {
  const {
    currentDate,
    view,
    preferences: { horizonWeeks },
  } = viewState;
  const [open, setOpen] = useState(false);
  const hydrated = useHydrated();
  const label = calendarActionLabel(isAdminOrManager);
  const action = { disabled: !hydrated, onClick: () => setOpen(true) };
  return (
    <>
      <CalendarPageHeader
        headerRef={calendarHeaderRef}
        summary={
          <div className="flex flex-wrap items-center gap-x-2">
            <span>{formatDateDisplay(currentDate, view, horizonWeeks)}</span>
            {view === 'week' && <PageHeaderSlot />}
          </div>
        }
        phonePeriod={formatDateDisplay(currentDate, view, horizonWeeks, true)}
        action={
          <Button {...action}>
            <CalendarPlus aria-hidden />
            {label}
          </Button>
        }
        phoneAction={
          <Button {...action} variant="ghost" size="icon" label={label}>
            <Plus className="size-5" />
          </Button>
        }
        queue={queue}
        tabs={tabs}
        navigation={<CalendarNavigation viewState={viewState} retry={retry} />}
        tools={tools}
      />
      {isAdminOrManager ? (
        <CalendarEntryDialog
          open={open}
          onOpenChange={setOpen}
          preselectedDate={currentDate}
          onManualEntrySuccess={onManualEntrySuccess}
          onJobSuccess={onSilentRefresh}
        />
      ) : (
        <ManualEntryDialog
          controlledOpen={open}
          onOpenChange={setOpen}
          preselectedDate={currentDate}
          onSuccess={onManualEntrySuccess}
        />
      )}
    </>
  );
}

function CalendarNavigation({
  viewState,
  retry,
}: {
  viewState: CalendarViewState;
  retry: (() => Promise<void>) | null;
}) {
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
        onClick={handleNext}
        disabled={!hydrated}
      >
        <ChevronRight />
      </Button>
      {retry && <RefreshButton onRefresh={retry} />}
    </>
  );
}
