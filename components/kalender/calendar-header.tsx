'use client';

import { useState } from 'react';
import { useHydrated } from '@/hooks/use-hydrated';
import { formatDateDisplay, todayButtonLabel } from '@/lib/calendar/header-labels';
import { isCurrentCalendarPeriod } from '@/lib/calendar/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { ManualEntryDialog } from '@/components/manual-entry-dialog';
import { CalendarEntryDialog } from './calendar-entry-dialog';
import { ParkplatzButton } from './parkplatz-button';
import type { TimeEntry } from '@/lib/time-tracking/types';
import type { CalendarView } from './calendar-container';
import {
  CALENDAR_ACTION_CLASS,
  CALENDAR_ACTIONS,
  CALENDAR_ENTRY_CLASS,
  CALENDAR_PERIOD_CLASS,
  CALENDAR_REFRESH_CLASS,
  CALENDAR_STEP_CLASS,
  CALENDAR_TODAY_CLASS,
  CalendarHeaderFrame,
  TodayLabel,
} from './calendar-parts';

interface CalendarHeaderProps {
  currentDate: Date;
  view: CalendarView;
  /** The container's one "today"; "Heute" is inactive while its period shows. */
  todayIso: string;
  /** The board's horizon; the date display names the whole span (P1-24a). */
  horizonWeeks: number;
  onPrevious: () => void;
  onNext: () => void;
  onToday: () => void;
  /** Awaited by the RefreshButton; the container owns the fetches. */
  onRefresh: () => Promise<void>;
  onManualEntrySuccess?: (entries: TimeEntry[]) => void | Promise<void>;
  isAdminOrManager?: boolean;
  onJobSuccess?: () => void | Promise<void>;
  parkedJobCount?: number;
  parkplatzOpen?: boolean;
  onParkplatzToggle?: () => void;
  parkplatzButtonRef?: React.RefObject<HTMLButtonElement | null>;
  dispatchPanelOpen?: boolean;
  onDispatchPanelToggle?: () => void;
}

type CalendarHeaderActionsProps = CalendarHeaderProps & {
  hydrated: boolean;
  entryDialogOpen: boolean;
  onEntryDialogOpenChange: (open: boolean) => void;
};

/** The dispatch and Parkplatz toggles and the create action with its dialog for the role. */
function CalendarHeaderActions({
  currentDate,
  hydrated,
  isAdminOrManager = false,
  onManualEntrySuccess,
  onJobSuccess,
  parkedJobCount = 0,
  parkplatzOpen = false,
  onParkplatzToggle,
  parkplatzButtonRef,
  dispatchPanelOpen = false,
  onDispatchPanelToggle,
  entryDialogOpen,
  onEntryDialogOpenChange,
}: CalendarHeaderActionsProps): React.JSX.Element {
  return (
    <>
      {isAdminOrManager && onDispatchPanelToggle && (
        <Button
          variant={dispatchPanelOpen ? 'selected' : 'ghost'}
          size="default"
          className={CALENDAR_ACTION_CLASS}
          onClick={onDispatchPanelToggle}
          disabled={!hydrated}
          data-testid="dispatch-panel-toggle"
          aria-label={dispatchPanelOpen ? 'Einsätze schließen' : 'Einsätze öffnen'}
          title={dispatchPanelOpen ? 'Einsätze schließen' : 'Einsätze öffnen'}
          aria-pressed={dispatchPanelOpen}
        >
          {CALENDAR_ACTIONS.dispatch}
        </Button>
      )}
      {isAdminOrManager && onParkplatzToggle && (
        <ParkplatzButton
          ref={parkplatzButtonRef}
          count={parkedJobCount}
          isOpen={parkplatzOpen}
          onToggle={onParkplatzToggle}
        />
      )}
      <Button
        size="default"
        className={CALENDAR_ENTRY_CLASS}
        disabled={!hydrated}
        onClick={() => onEntryDialogOpenChange(true)}
      >
        {isAdminOrManager ? CALENDAR_ACTIONS.entry : CALENDAR_ACTIONS.ownTime}
      </Button>

      {isAdminOrManager ? (
        <CalendarEntryDialog
          open={entryDialogOpen}
          onOpenChange={onEntryDialogOpenChange}
          preselectedDate={currentDate}
          onManualEntrySuccess={onManualEntrySuccess}
          onJobSuccess={onJobSuccess}
        />
      ) : (
        <ManualEntryDialog
          controlledOpen={entryDialogOpen}
          onOpenChange={onEntryDialogOpenChange}
          preselectedDate={currentDate}
          onSuccess={onManualEntrySuccess}
        />
      )}
    </>
  );
}

export function CalendarHeader(props: CalendarHeaderProps) {
  const { currentDate, view, todayIso, horizonWeeks, onPrevious, onNext, onToday, onRefresh } = props;
  const [entryDialogOpen, setEntryDialogOpen] = useState(false);
  const hydrated = useHydrated();
  const isCurrentPeriod = isCurrentCalendarPeriod(currentDate, view, todayIso);

  return (
    <CalendarHeaderFrame
      navigation={
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            label="Zurück"
            className={CALENDAR_STEP_CLASS}
            onClick={onPrevious}
            disabled={!hydrated}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            label="Weiter"
            className={CALENDAR_STEP_CLASS}
            onClick={onNext}
            disabled={!hydrated}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <RefreshButton onRefresh={onRefresh} withRouteRefresh={false} className={CALENDAR_REFRESH_CLASS} />
          <span className={CALENDAR_PERIOD_CLASS.full}>
            {formatDateDisplay(currentDate, view, horizonWeeks)}
          </span>
          <span className={CALENDAR_PERIOD_CLASS.compact}>
            {formatDateDisplay(currentDate, view, horizonWeeks, true)}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={onToday}
            disabled={!hydrated || isCurrentPeriod}
            className={CALENDAR_TODAY_CLASS}
          >
            <TodayLabel label={todayButtonLabel(view, horizonWeeks)} />
          </Button>
        </>
      }
      actions={
        <CalendarHeaderActions
          {...props}
          hydrated={hydrated}
          entryDialogOpen={entryDialogOpen}
          onEntryDialogOpenChange={setEntryDialogOpen}
        />
      }
    />
  );
}
