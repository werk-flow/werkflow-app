'use client';

import type { TimeEntry } from '@/lib/time-tracking/types';
import { CalendarUndated } from './calendar-undated';
import type { UndatedLayout } from './calendar-undated-skeleton';
import { CalendarHeader } from './calendar-header';
import { Button } from '@/components/ui/button';
import { Send } from 'lucide-react';
import { useHydrated } from '@/hooks/use-hydrated';
import { ParkplatzButton } from './parkplatz-button';
import { CalendarViewTabs } from './calendar-view-tabs';
import { BoardToolbar } from './board/board-toolbar';
import type { CalendarMember } from './members';
import { useSetDialogs } from './calendar-open-dialogs';
import type { CalendarPanels } from './use-calendar-overlays';
import type { CalendarViewScope } from './use-calendar-view-scope';
import type { CalendarViewState } from './use-calendar-view-state';
import type { UndatedQueue } from './use-parking-data';

type CalendarToolbarProps = {
  viewState: CalendarViewState;
  viewScope: CalendarViewScope;
  panels: CalendarPanels;
  members: CalendarMember[];
  isAdminOrManager: boolean;
  phone: boolean;
  undated: UndatedQueue | undefined;
  undatedLayout?: UndatedLayout | undefined;
  parkingFailed: boolean;
  parkingLoading: boolean;
  parkplatzButtonRef: React.RefObject<HTMLButtonElement | null>;
  onManualEntrySuccess: (entries: TimeEntry[]) => void;
  onSilentRefresh: () => void;
};

/** The calendar's header and view tabs with the member scope and, on the desktop board, the board toolbar. */
export function CalendarToolbar({
  viewState,
  viewScope,
  panels,
  members,
  isAdminOrManager,
  phone,
  undated,
  undatedLayout,
  parkingFailed,
  parkingLoading,
  parkplatzButtonRef,
  onManualEntrySuccess,
  onSilentRefresh,
}: CalendarToolbarProps): React.JSX.Element {
  const { view, setView, preferences, updatePreferences } = viewState;
  const { dispatchPanelOpen, setParkplatzOpen, setDispatchPanelOpen } = panels;
  const setDialogs = useSetDialogs();

  const hydrated = useHydrated();
  const board = isAdminOrManager && view === 'week';
  return (
    <CalendarHeader
      phone={phone}
      viewState={viewState}
      isAdminOrManager={isAdminOrManager}
      onManualEntrySuccess={onManualEntrySuccess}
      onSilentRefresh={onSilentRefresh}
      queue={
        isAdminOrManager && (
          <CalendarUndated visible={board} queue={undated} layout={undatedLayout} onPlanned={onSilentRefresh}>
            <Button
              variant={dispatchPanelOpen ? 'selected' : 'ghost'}
              size="sm"
              onClick={() => {
                setDispatchPanelOpen((open) => !open);
                setParkplatzOpen(false);
              }}
              disabled={!hydrated}
              data-testid="dispatch-panel-toggle"
              aria-label={dispatchPanelOpen ? 'Einsätze schließen' : 'Einsätze öffnen'}
              aria-pressed={dispatchPanelOpen}
            >
              <Send aria-hidden />
              Einsätze
            </Button>
            <ParkplatzButton
              ref={parkplatzButtonRef}
              count={parkingFailed ? null : parkingLoading ? 'loading' : viewScope.filteredParkedJobs.length}
              isOpen={panels.parkplatzOpen}
              onToggle={() => {
                setParkplatzOpen((open) => !open);
                setDispatchPanelOpen(false);
              }}
            />
          </CalendarUndated>
        )
      }
      tabs={<CalendarViewTabs value={view} onChange={setView} />}
      tools={
        <BoardToolbar
          preferences={preferences}
          onChange={updatePreferences}
          teams={viewScope.boardTeams}
          showActualTime={viewScope.showActualTime}
          onHelp={() => setDialogs({ helpOpen: true })}
          board={board}
          phone={phone}
          members={isAdminOrManager ? members : []}
          showWorkingHours={viewState.showWorkingHours}
          onShowWorkingHoursChange={viewState.setShowWorkingHours}
        />
      }
    />
  );
}
