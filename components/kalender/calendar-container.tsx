'use client';

import { useContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { CalendarDragProvider } from './drag-engine/drag-engine';
import { CalendarLiveRegion, useCalendarAnnounce } from './surface/live-region';
import { useCalendarMutations, type CalendarMutations } from './mutations/use-calendar-mutations';
import { useQualificationWarningConfirmation } from '@/components/auftraege/shared/qualification-warning-dialog-lazy';
import { CalendarTimeCorrectionDialog } from './calendar-time-correction-dialog';
import { useBanner } from '@/components/ui/banner';
import { UndatedPreview } from './calendar-undated';
import { CalendarPage, CalendarQueueContext, useCalendarQueue } from '@/components/shared/calendar-page';
import { PageHeaderSlotProvider } from '@/components/shared/page-action';
import { EmbeddedCalendarContext } from './embedded-calendar-context';
import { usePlanningWarningConfirmation } from './use-planning-warning-dialog';
import type { CalendarInitialData } from './use-calendar-range-data';
import type { OrgRole } from '@/lib/roles';
import type { OrganizationTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { OrganizationHolidayCalendar } from '@/lib/personnel/targets';
import type { CalendarPreferences } from '@/lib/calendar/preferences';
import type { UndatedJobs } from '@/lib/calendar/calendar-undated-read';
import { isCalendarShortcutKey } from '@/lib/calendar/shortcut-guard';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { toLocalDateString } from '@/lib/utils';
import { CalendarBody } from './calendar-body';
import { CalendarDialogs } from './calendar-dialogs';
import { CalendarToolbar } from './calendar-toolbar';
import type { CalendarMember } from './members';
import { useCalendarData } from './use-calendar-data';
import { useCalendarStateMarker, usePhoneQuery } from './use-calendar-layout';
import {
  useCalendarOverlays,
  useCalendarSurfaceActions,
  type CalendarOverlays,
} from './use-calendar-overlays';
import { useCalendarViewScope } from './use-calendar-view-scope';
import { useCalendarViewState, type CalendarViewState } from './use-calendar-view-state';
import { useManualEntryBridge } from './use-manual-entry-bridge';
import { useParkFlow } from './use-park-flow';
import { useScopeActive } from './use-scope-active';
import { BoardAbsencesContext, useIndexedBoardAbsences } from './board-absences-context';

export type CalendarView = 'day' | 'week' | 'month';

export interface CalendarContainerProps {
  organizationId: string;
  currentUserId: string;
  currentUserRole: OrgRole;
  isAdminOrManager: boolean;
  members: CalendarMember[];
  organizationSettings: OrganizationTimeTrackingSettings;
  holidayCalendar?: OrganizationHolidayCalendar;
  /** Server-rendered window with the exact range it was read for (PF-17). */
  initialData?: CalendarInitialData | undefined;
  initialDate?: string;
  /** The caller's saved preferences (P1-24a, criterion 20). */
  initialPreferences: CalendarPreferences;
  /** The landing view the page resolved from the preferences and the role (D1). */
  initialView: CalendarView;
  undatedJobs?: UndatedJobs | null | undefined;
}

export function CalendarContainer(props: CalendarContainerProps): React.JSX.Element {
  return (
    <CalendarLiveRegion>
      <CalendarDragProvider>
        <ScopedCalendarContainer
          key={`${props.organizationId}:${props.currentUserId}:${props.currentUserRole}:${props.initialDate ?? ''}`}
          {...props}
        />
      </CalendarDragProvider>
    </CalendarLiveRegion>
  );
}

/**
 * The first half of the scoped calendar's hooks, up to the reads: scope, the
 * two warning confirmations, view state, overlays and the read owner.
 */
function useScopedCalendarReads({
  organizationId,
  currentUserId,
  currentUserRole,
  isAdminOrManager,
  holidayCalendar,
  initialData,
  initialDate,
  initialPreferences,
  initialView,
  undatedJobs,
}: CalendarContainerProps) {
  const { scopeActive, isScopeActive } = useScopeActive();
  const { showBanner } = useBanner();
  const embedded = useContext(EmbeddedCalendarContext);
  const announce = useCalendarAnnounce();
  const { requestApproval, warningDialog } = useQualificationWarningConfirmation();
  const { requestApproval: requestPlanningApproval, warningDialog: planningWarningDialog } =
    usePlanningWarningConfirmation();
  const phone = usePhoneQuery();
  // The calendar's one clock read for "today": the Berlin business date, the
  // same day the server window and the day-change re-render follow. Every view,
  // the header and "Heute" take it from here.
  const todayIso = getBusinessTodayIso();
  const viewState = useCalendarViewState({
    phone,
    organizationId,
    initialPreferences,
    initialView,
    initialDate,
    todayIso,
  });
  const overlays = useCalendarOverlays();

  const parkplatzButtonRef = useRef<HTMLButtonElement>(null);

  const data = useCalendarData({
    organizationId,
    identityKey: `${currentUserId}:${currentUserRole}`,
    needed: viewState.needed,
    initialData,
    holidayCalendar,
    isAdminOrManager,
    isScopeActive,
    undatedJobs,
  });
  return {
    embedded,
    scopeActive,
    isScopeActive,
    showBanner,
    announce,
    requestApproval,
    warningDialog,
    requestPlanningApproval,
    planningWarningDialog,
    phone,
    todayIso,
    viewState,
    overlays,
    parkplatzButtonRef,
    data,
  };
}

type ScopedCalendarReads = ReturnType<typeof useScopedCalendarReads>;

/** The optimistic owner, its banners bound to the calendar's scope: a closed scope shows none. */
function useScopedCalendarMutations({
  scopeActive,
  isScopeActive,
  showBanner,
  requestApproval,
  requestPlanningApproval,
  data,
}: ScopedCalendarReads): CalendarMutations {
  return useCalendarMutations({
    beginMutation: data.handleOperationStart,
    coverSaveEcho: data.range.coverSaveEcho,
    updateJobs: data.range.updateJobs,
    updateParkedJobs: data.updateParkedJobs,
    jobsRef: data.calendarJobsRef,
    showBanner: useCallback(
      (banner) => {
        if (!scopeActive.current) return () => {};
        return showBanner({
          ...banner,
          ...(banner.actionLabel ? { actionIcon: <Undo2 className="size-3.5" /> } : {}),
        });
      },
      [scopeActive, showBanner],
    ),
    isScopeActive,
    requestApproval,
    requestPlanningApproval,
    silentRefresh: data.handleSilentRefresh,
  });
}

/** The keyboard commands of the scoped calendar; `c` creates only for a caller who may. */
function useCalendarCommandKeys(
  viewState: CalendarViewState,
  overlays: CalendarOverlays,
  mutations: CalendarMutations,
  isAdminOrManager: boolean,
  scrollContainerRef: React.RefObject<HTMLDivElement | null>,
): void {
  const { actionDate, view, setView } = viewState;
  const { setAddEntry, setHelpOpen } = overlays;
  const handleCreateShortcut = useMemo(
    () => (isAdminOrManager ? () => setAddEntry({ date: toLocalDateString(actionDate) }) : null),
    [isAdminOrManager, actionDate, setAddEntry],
  );
  const handleHelpShortcut = useCallback(() => setHelpOpen(true), [setHelpOpen]);
  useCalendarShortcuts({
    view,
    setView,
    onToday: viewState.handleToday,
    onNext: viewState.handleNext,
    onPrevious: viewState.handlePrevious,
    onCreate: handleCreateShortcut,
    onUndo: mutations.undoLast,
    onHelp: handleHelpShortcut,
    setDayZoom: viewState.setDayZoom,
    scrollContainerRef,
  });
}

/** The office week shows its skeleton only on arrival. Once the range has
 * settled, a join catch-up must not take the same window back to that frame. */
function useWeekPresented(viewState: CalendarViewState, office: boolean, pending: boolean) {
  const { view, needed } = viewState;
  const week = office && view === 'week' ? `${needed.start.getTime()}:${needed.end.getTime()}` : null;
  const [presented, setPresented] = useState(pending ? null : week);
  const next = pending && week !== presented ? null : week;
  if (next !== presented) setPresented(next);
  return week !== null && week === presented;
}

/**
 * The second half of the scoped calendar's hooks, built on the reads: the
 * optimistic owner, the manual-entry bridge, the shortcuts, the
 * view scope, the park flow, the surface actions and the readiness marker.
 */
function useScopedCalendarFlows(
  { organizationId, currentUserId, isAdminOrManager, members }: CalendarContainerProps,
  reads: ScopedCalendarReads,
) {
  const { showBanner, viewState, overlays, data } = reads;
  const { preferences, view, needed } = viewState;
  const { range, handleOperationStart } = data;
  const { readiness } = range;
  // The skeleton replaces the grid only while no data exists at all (first
  // open, organization switch). Navigating to an uncovered window keeps the
  // grid mounted and marks it busy.
  const weekPresented = useWeekPresented(viewState, isAdminOrManager, readiness.kind === 'loading');
  const awaitingFirstData = readiness.kind === 'loading' && !readiness.hasData;
  const isLoading = awaitingFirstData && !weekPresented;
  const showUnavailable = readiness.kind === 'unavailable' || (awaitingFirstData && weekPresented);
  const isReloading = readiness.kind === 'loading' && readiness.hasData;

  const mutations = useScopedCalendarMutations(reads);

  const handleManualEntrySuccess = useManualEntryBridge({
    userId: currentUserId,
    organizationId,
    needed,
    beginOperation: handleOperationStart,
    setEntries: range.updateEntries,
  });

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  useCalendarCommandKeys(viewState, overlays, mutations, isAdminOrManager, scrollContainerRef);

  const viewScope = useCalendarViewScope({
    view,
    preferences,
    showWorkingHours: viewState.showWorkingHours,
    entries: range.entries,
    calendarJobs: range.jobs,
    parkedJobs: data.parkedJobs,
    members,
    boardRows: range.board.rows,
    isAdminOrManager,
    currentUserId,
  });

  const parkFlow = useParkFlow({
    mutations,
    showBanner,
    parkingContextsRef: data.parkingContextsRef,
    fetchParkingContexts: data.fetchParkingContexts,
    fetchParkedJobs: data.fetchParkedJobs,
  });

  const { surfaceActions, handleSessionClick } = useCalendarSurfaceActions({
    overlays,
    isAdminOrManager,
    onPark: parkFlow.handlePark,
    members,
  });

  const calendarStale = readiness.kind === 'ready' && readiness.isStale;
  const verticalScroller = useCallback(() => scrollContainerRef.current, []);
  useCalendarStateMarker(scrollContainerRef, {
    readinessKind: showUnavailable ? 'unavailable' : readiness.kind,
    calendarStale,
    view,
    neededStartIso: needed.start.toISOString(),
    horizonWeeks: preferences.horizonWeeks,
  });

  return {
    isLoading,
    isReloading,
    mutations,
    handleManualEntrySuccess,
    viewScope,
    parkFlow,
    surfaceActions,
    handleSessionClick,
    showUnavailable,
    calendarStale,
    scrollContainerRef,
    verticalScroller,
  };
}

/**
 * One organization, user and role's calendar. The hooks run in a fixed order
 * that the effects depend on: scope, view state, the range owner and the
 * Parkplatz reads, the optimistic owner, then the manual-entry bridge, the
 * shortcuts and the readiness marker.
 */
function ScopedCalendarContainer(props: CalendarContainerProps) {
  const { organizationId, currentUserId, currentUserRole, isAdminOrManager, members } = props;
  const reads = useScopedCalendarReads(props);
  const { phone, todayIso, viewState, overlays, data, showBanner, announce } = reads;
  const flows = useScopedCalendarFlows(props, reads);
  const { mutations, parkFlow, viewScope, handleManualEntrySuccess } = flows;
  const { handleSilentRefresh } = data;
  const boardRows = data.range.board.rows;
  const viewer = { currentUserId, currentUserRole, isAdminOrManager };
  const shared = { overlays, parkFlow, data, viewScope, mutations, ...viewer };
  // The board, its card popovers, the header's create dialog and the overlay
  // dialogs all mark absent people from the days this range loaded.
  const absences = useIndexedBoardAbsences(data.range.board);
  const queue = useCalendarQueue(
    isAdminOrManager && viewState.view === 'week' && data.undated !== undefined,
    phone,
    {
      total: data.undated?.failed ? undefined : data.undated?.shown?.total,
      inert: flows.calendarStale || flows.isReloading,
      preview: (layout) => data.undated && <UndatedPreview queue={data.undated} layout={layout} />,
    },
  );

  return (
    <BoardAbsencesContext value={absences}>
      <CalendarQueueContext value={queue}>
        <CalendarPage embedded={reads.embedded}>
          <PageHeaderSlotProvider>
            {mutations.timeCorrectionDraft && (
              <CalendarTimeCorrectionDialog
                organizationId={organizationId}
                draft={mutations.timeCorrectionDraft}
                rows={boardRows}
                onClose={mutations.closeTimeCorrection}
                onSubmitted={handleSilentRefresh}
              />
            )}
            <CalendarToolbar
              undated={data.undated}
              undatedLayout={queue.layout}
              viewState={viewState}
              viewScope={viewScope}
              overlays={overlays}
              members={members}
              isAdminOrManager={isAdminOrManager}
              phone={phone}
              parkingFailed={data.parkingFailed}
              parkingLoading={data.parkingLoading}
              parkplatzButtonRef={reads.parkplatzButtonRef}
              onManualEntrySuccess={handleManualEntrySuccess}
              onSilentRefresh={handleSilentRefresh}
            />
            <CalendarBody
              {...shared}
              scrollContainerRef={flows.scrollContainerRef}
              isLoading={flows.isLoading}
              isReloading={flows.isReloading}
              calendarStale={flows.calendarStale}
              showUnavailable={flows.showUnavailable}
              viewState={viewState}
              surfaceActions={flows.surfaceActions}
              phone={phone}
              organizationSettings={props.organizationSettings}
              onSessionClick={flows.handleSessionClick}
              verticalScroller={flows.verticalScroller}
              todayIso={todayIso}
            />
            <CalendarDialogs
              {...shared}
              members={members}
              boardRows={boardRows}
              showBanner={showBanner}
              announce={announce}
              onManualEntrySuccess={handleManualEntrySuccess}
            />
            {reads.warningDialog}
            {reads.planningWarningDialog}
          </PageHeaderSlotProvider>
        </CalendarPage>
      </CalendarQueueContext>
    </BoardAbsencesContext>
  );
}

// The `?` overlay lists exactly these keys (lib/calendar/shortcuts.test.ts reads this file).
/** Keyboard shortcuts (P1-24a, criterion 18) outside fields and dialogs. */
function useCalendarShortcuts({
  view,
  setView,
  onToday,
  onNext,
  onPrevious,
  onCreate,
  onUndo,
  onHelp,
  setDayZoom,
  scrollContainerRef,
}: {
  view: CalendarView;
  setView: (view: CalendarView) => void;
  onToday: () => void;
  onNext: () => void;
  onPrevious: () => void;
  /** Null for a caller who may not create entries. */
  onCreate: (() => void) | null;
  /** True when an operation was undone. */
  onUndo: () => boolean;
  onHelp: () => void;
  setDayZoom: React.Dispatch<React.SetStateAction<number>>;
  /** The calendar's scroller: a calendar its page hides (the office start's tasks pane) takes no key. */
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
}): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const { defaultPrevented, metaKey, ctrlKey, altKey } = event;
      const target = event.target instanceof Element ? event.target : null;
      if (!isCalendarShortcutKey({ defaultPrevented, metaKey, ctrlKey, altKey, target })) return;
      if (!scrollContainerRef.current?.getClientRects().length) return;
      switch (event.key) {
        case 't':
          onToday();
          break;
        case 'j':
          onNext();
          break;
        case 'k':
          onPrevious();
          break;
        case 'd':
          setView('day');
          break;
        case 'w':
          setView('week');
          break;
        case 'm':
          setView('month');
          break;
        case 'c':
          if (onCreate) onCreate();
          break;
        case 'z':
          if (onUndo()) event.preventDefault();
          break;
        case '?':
          onHelp();
          break;
        case '+':
          if (view === 'day') setDayZoom((zoom) => Math.min(3, zoom * 1.25));
          break;
        case '-':
          if (view === 'day') setDayZoom((zoom) => Math.max(0.5, zoom / 1.25));
          break;
        default:
          return;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [view, setView, onToday, onNext, onPrevious, onCreate, onUndo, onHelp, setDayZoom, scrollContainerRef]);
}
