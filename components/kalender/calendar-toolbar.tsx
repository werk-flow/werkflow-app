'use client';

import type { TimeEntry } from '@/lib/time-tracking/types';
import { CalendarHeader } from './calendar-header';
import { Button } from '@/components/ui/button';
import { Send } from 'lucide-react';
import { useHydrated } from '@/hooks/use-hydrated';
import { ParkplatzButton } from './parkplatz-button';
import { CalendarViewTabs } from './calendar-view-tabs';
import { BoardToolbar } from './board/board-toolbar';
import type { CalendarMember } from './members';
import type { CalendarOverlays } from './use-calendar-overlays';
import type { CalendarViewScope } from './use-calendar-view-scope';
import type { CalendarViewState } from './use-calendar-view-state';

type CalendarToolbarProps = {
  viewState: CalendarViewState;
  viewScope: CalendarViewScope;
  overlays: CalendarOverlays;
  members: CalendarMember[];
  isAdminOrManager: boolean;
  phone: boolean;
  failed: boolean;
  calendarHeaderRef: React.RefObject<HTMLDivElement | null>;
  parkplatzButtonRef: React.RefObject<HTMLButtonElement | null>;
  onRefresh: () => Promise<void>;
  onManualEntrySuccess: (entries: TimeEntry[]) => void;
  onSilentRefresh: () => void;
};

/** The calendar's header and view tabs with the member scope and, on the desktop board, the board toolbar. */
export function CalendarToolbar({
  viewState,
  viewScope,
  overlays,
  members,
  isAdminOrManager,
  phone,
  failed,
  calendarHeaderRef,
  parkplatzButtonRef,
  onRefresh,
  onManualEntrySuccess,
  onSilentRefresh,
}: CalendarToolbarProps): React.JSX.Element {
  const { view, setView, preferences, updatePreferences } = viewState;
  const { setParkplatzOpen, setDispatchPanelOpen, setHelpOpen } = overlays;

  const hydrated = useHydrated();
  const board = isAdminOrManager && view === 'week';
  return (
    <CalendarHeader
      viewState={viewState}
      isAdminOrManager={isAdminOrManager}
      calendarHeaderRef={calendarHeaderRef}
      onManualEntrySuccess={onManualEntrySuccess}
      onSilentRefresh={onSilentRefresh}
      retry={failed ? onRefresh : null}
      queue={
        isAdminOrManager && (
          <>
            <Button
              variant={overlays.dispatchPanelOpen ? 'selected' : 'ghost'}
              size="sm"
              onClick={() => {
                setDispatchPanelOpen((open) => !open);
                setParkplatzOpen(false);
              }}
              disabled={!hydrated}
              data-testid="dispatch-panel-toggle"
              aria-label={overlays.dispatchPanelOpen ? 'Einsätze schließen' : 'Einsätze öffnen'}
              aria-pressed={overlays.dispatchPanelOpen}
            >
              <Send aria-hidden />
              Einsätze
            </Button>
            <ParkplatzButton
              ref={parkplatzButtonRef}
              count={viewScope.filteredParkedJobs.length}
              isOpen={overlays.parkplatzOpen}
              onToggle={() => {
                setParkplatzOpen((open) => !open);
                setDispatchPanelOpen(false);
              }}
            />
          </>
        )
      }
      tabs={<CalendarViewTabs view={view} onViewChange={setView} />}
      tools={
        <BoardToolbar
          preferences={preferences}
          onChange={updatePreferences}
          teams={viewScope.boardTeams}
          showActualTime={viewScope.showActualTime}
          onHelp={() => setHelpOpen(true)}
          board={board}
          phone={phone}
          onRefresh={failed ? null : onRefresh}
          members={isAdminOrManager ? members : []}
          showWorkingHours={viewState.showWorkingHours}
          onShowWorkingHoursChange={viewState.setShowWorkingHours}
        />
      }
    />
  );
}
