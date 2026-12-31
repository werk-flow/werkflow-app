'use client';

import { useContext, useLayoutEffect, useMemo, useRef } from 'react';
import { KalenderContentSkeleton } from '@/components/loading-states/kalender-content-skeleton';
import {
  CalendarGrid,
  CalendarGridHead,
  CALENDAR_WEEK_SCROLL_STYLE,
} from '@/components/shared/calendar-grid';
import { VisitLegend } from '@/components/shared/calendar-visit';
import { useHydrated } from '@/hooks/use-hydrated';
import { useServerAction } from '@/hooks/use-server-action';
import { ScrollRegion } from '@/components/ui/scroll-region';
import { SectionError } from '@/components/ui/section-error';
import type { CalendarBoardContext } from '@/lib/calendar/board';
import { boardColumns } from '@/lib/calendar/board-layout';
import { schoolCalendarEntries } from '@/lib/calendar/board-model';
import { scopedEntries, scopedJobs } from '@/lib/calendar/member-scope';
import { CALENDAR_FILTER_RESET } from '@/lib/calendar/preferences';
import type { OrgRole } from '@/lib/roles';
import type { OrganizationTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { WorkSession } from '@/lib/time-tracking/types';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { useCalendarAnnounce } from './surface/live-region';
import { loadingPhoneWeek, PhoneDates } from './board/phone-week-parts';
import { calendarAnchorDate, isCurrentCalendarPeriod } from '@/lib/calendar/navigation';
import { cn, formatGermanDate, toLocalDateString } from '@/lib/utils';
import { Plantafel } from './board/plantafel';
import type { CalendarSurfaceActions } from './board/types';
import { CalendarColumn, CalendarQueueContext } from '@/components/shared/calendar-page';
import { DayView } from './day-view/day-view';
import { MonthView } from './month-view/month-view';
import type { CalendarMutations } from './mutations/use-calendar-mutations';
import { CalendarRetry } from './calendar-read-error';
import { DispatchPanel } from './dispatch-panel';
import { ParkplatzPanel } from './parkplatz-panel';
import type { CalendarData } from './use-calendar-data';
import type { CalendarOverlays } from './use-calendar-overlays';
import type { CalendarViewScope } from './use-calendar-view-scope';
import type { CalendarViewState } from './use-calendar-view-state';
import type { ParkFlowState } from './use-park-flow';

type CalendarSurfaceProps = {
  viewState: CalendarViewState;
  viewScope: CalendarViewScope;
  data: CalendarData;
  mutations: CalendarMutations;
  surfaceActions: CalendarSurfaceActions;
  parkFlow: ParkFlowState;
  phone: boolean;
  organizationSettings: OrganizationTimeTrackingSettings;
  currentUserId: string;
  currentUserRole: OrgRole;
  isAdminOrManager: boolean;
  onSessionClick: (session: WorkSession) => void;
  verticalScroller: () => HTMLElement | null;
  /** The local calendar date the surfaces mark as today. */
  todayIso: string;
};

type CalendarBodyProps = CalendarSurfaceProps & {
  overlays: CalendarOverlays;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  isLoading: boolean;
  isReloading: boolean;
  calendarStale: boolean;
  showUnavailable: boolean;
};

/**
 * The calendar's own scroller with the active view and, on a desktop, a
 * panel beside it. The scroller carries the readiness marker and goes
 * busy and inert while an uncovered window loads or the data is stale. The
 * pair carries the unconfirmed marker from an optimistic move until the
 * settlement read lands: the range owner knows that window, not which card
 * moved, so every card in it counts as unconfirmed (lib/ui/unconfirmed.ts).
 */
export function CalendarBody(props: CalendarBodyProps): React.JSX.Element {
  const { overlays, scrollContainerRef, isLoading, isReloading, calendarStale, showUnavailable, ...surface } =
    props;
  useTodayJump(scrollContainerRef, surface, !isLoading && !isReloading && !showUnavailable && !calendarStale);
  const { parkFlowRef, setParkingContextJob, setScheduleParkedJob } = surface.parkFlow;
  const unconfirmed = surface.data.range.isUnconfirmed || surface.data.parkedJobsUnconfirmed;
  const { parkingFailed } = surface.data;
  const { inPanel, staleWeek, readError } = useCalendarNotice(props);
  const queue = useContext(CalendarQueueContext);
  const holdWeek = queue?.inert;
  const inert = (isReloading || calendarStale) && !holdWeek;
  return (
    <>
      {!showUnavailable && !staleWeek && !inPanel && readError}
      {/* Each panel sits beside the calendar on a desktop, so the board keeps every column reachable. */}
      <div
        className={cn('flex flex-1', staleWeek ? 'min-h-16' : 'min-h-0')}
        {...unconfirmedMarker(unconfirmed)}
      >
        <CalendarColumn>
          {staleWeek && !queue?.phone && readError}
          <ScrollRegion
            name="calendar"
            axes="both"
            focusable={{ label: 'Kalenderansicht' }}
            className={cn(
              'flex-1 overscroll-none transition-opacity',
              inert && 'opacity-60',
              queue?.phone && '[overflow-anchor:none]',
            )}
            data-calendar-scroll-container=""
            style={surface.viewState.view === 'week' ? CALENDAR_WEEK_SCROLL_STYLE : undefined}
            aria-busy={isReloading || undefined}
            inert={inert || undefined}
            ref={scrollContainerRef}
          >
            <CalendarPlan
              surface={surface}
              isLoading={isLoading}
              showUnavailable={showUnavailable}
              error={showUnavailable && !inPanel ? readError : null}
            />
          </ScrollRegion>
        </CalendarColumn>
        {surface.isAdminOrManager && overlays.dispatchPanelOpen && (
          <DispatchPanel
            onClose={() => overlays.setDispatchPanelOpen(false)}
            onChanged={surface.data.handleSilentRefresh}
          />
        )}
        {surface.isAdminOrManager && overlays.parkplatzOpen && (
          <ParkplatzPanel
            error={inPanel ? readError : null}
            loading={!parkingFailed && surface.data.parkingLoading}
            jobs={surface.viewScope.filteredParkedJobs}
            onClose={() => overlays.setParkplatzOpen(false)}
            memberNames={surface.viewScope.memberNameMap}
            parkingContexts={surface.data.parkingContexts}
            onEditContext={(job) => {
              parkFlowRef.current = null;
              setParkingContextJob(job);
            }}
            onDispatchJob={(job) => overlays.setParkedDispatchJob(job)}
            onScheduleJob={(job) => setScheduleParkedJob(job)}
          />
        )}
      </div>
      {/* The phone queue comes before retry in the tab order. Lay the notice above
          the plan after the old slot has saved its focus and visible bounds. */}
      {staleWeek && queue?.phone && <div className="order-first">{readError}</div>}
    </>
  );
}

function useCalendarNotice({
  calendarStale,
  showUnavailable,
  viewState,
  overlays,
  data,
  isAdminOrManager,
  scrollContainerRef,
}: CalendarBodyProps) {
  const queue = useContext(CalendarQueueContext);
  const retry = useServerAction(data.handleManualRefresh);
  // A phone panel covers the calendar. Show the one retry there while it is open.
  const inPanel = data.parkingFailed && overlays.parkplatzOpen;
  const staleWeek = calendarStale && isAdminOrManager && viewState.view === 'week' && !inPanel;
  const unavailable = showUnavailable ? viewState.view : null;
  const title = calendarReadFailure(calendarStale, data.parkingFailed, unavailable, staleWeek);
  const inset = inPanel || unavailable === 'week';
  // A stale plan is inert. Keep focus in its notice until the plan can receive it.
  const Notice = staleWeek ? CalendarRetry : SectionError;
  const readError = title ? (
    <Notice
      className={cn(
        staleWeek ? 'border-b py-2 sm:py-4' : inset ? 'px-4' : 'px-4 sm:px-6 md:px-8 2xl:px-10',
        staleWeek && queue?.phone && 'px-4',
      )}
      title={title}
      onRetry={() => {
        if (queue?.active && showUnavailable) scrollContainerRef.current?.focus({ preventScroll: true });
        void retry.run();
      }}
      retryPending={retry.isPending}
    />
  ) : null;
  return { inPanel, staleWeek, readError };
}

function CalendarPlan({
  surface,
  isLoading,
  showUnavailable,
  error,
}: {
  surface: CalendarSurfaceProps;
  isLoading: boolean;
  showUnavailable: boolean;
  error: React.ReactNode;
}) {
  const queue = useContext(CalendarQueueContext);
  const firstFrame = !useHydrated() && !isLoading;
  const content = showUnavailable ? (
    <FailedSurface {...surface} error={error} />
  ) : isLoading ? (
    <LoadingSurface {...surface} />
  ) : (
    <CalendarSurface {...surface} />
  );
  const { viewState, todayIso, isAdminOrManager } = surface;
  const ownDay = viewState.view === 'day' && !isAdminOrManager;
  if (viewState.view !== 'week' && !ownDay) return content;
  // The server cannot know the width, so CSS shows a phone its own layout until hydration.
  // A resolved week chooses its phone preview after Plantafel has applied the saved filters.
  const firstWeek = firstFrame && !ownDay && showUnavailable;
  const firstDay = firstFrame && ownDay && !showUnavailable;
  return (
    <>
      {firstWeek &&
        loadingPhoneWeek(
          weekColumns(viewState, todayIso),
          isAdminOrManager ? 6 : 1,
          viewState.phoneSelection.date,
        )}
      {firstDay && (
        <div className="sm:hidden">
          <LoadingSurface {...surface} />
        </div>
      )}
      {/* Detach both parts together so the queue can measure focus before the dates disappear. */}
      {queue?.inert && (
        <div className="contents">
          <PhoneDates
            columns={weekColumns(viewState, todayIso)}
            loading="rows"
            selectedDate={viewState.phoneSelection.date}
          />
        </div>
      )}
      {/* Keep the queue outside the inert plan without moving it above the date strip. */}
      <div
        inert={queue?.inert}
        className={
          firstWeek || firstDay ? 'contents max-sm:hidden' : queue?.inert ? 'opacity-60' : 'contents'
        }
      >
        {content}
      </div>
    </>
  );
}

/** A jump to today can reveal a hidden weekend, even before the first read finishes. */
function boardWeekAnchor(viewState: CalendarViewState, todayIso: string) {
  const anchorIso = toLocalDateString(viewState.currentDate);
  return { anchorIso, revealToday: !!viewState.todayJump && anchorIso === todayIso };
}

function weekColumns(viewState: CalendarViewState, todayIso: string) {
  const { horizonWeeks, hideWeekends } = viewState.preferences;
  return boardColumns({ ...boardWeekAnchor(viewState, todayIso), horizonWeeks, hideWeekends, todayIso });
}

function FailedSurface({
  phone,
  viewState,
  todayIso,
  data,
  error,
}: CalendarSurfaceProps & { error: React.ReactNode }) {
  const columns = viewState.view === 'week' ? weekColumns(viewState, todayIso) : null;
  const notice = error ?? <p className="p-4">Kalender konnte nicht geladen werden.</p>;
  if (!columns) return notice;
  if (!phone)
    return (
      <>
        <VisitLegend />
        <CalendarGrid columns={columns} role="table" aria-label="Wochentage">
          <CalendarGridHead columns={columns} loading="rows" />
        </CalendarGrid>
        <div className="sticky left-0 border-b py-2">{notice}</div>
      </>
    );
  return (
    <>
      <PhoneDates
        columns={columns}
        selection={{
          date: viewState.phoneSelection.date,
          select: (date) => {
            // The failed week covers this day, so navigation alone would keep showing the failure.
            data.handleSilentRefresh();
            viewState.handleOpenDay(calendarAnchorDate(date));
          },
        }}
      />
      {notice}
    </>
  );
}

/** The view's frame with the dates and the density it will have. */
function LoadingSurface({
  viewState,
  todayIso,
  isAdminOrManager,
}: Pick<CalendarSurfaceProps, 'viewState' | 'todayIso' | 'isAdminOrManager'>): React.JSX.Element {
  const { density } = viewState.preferences;
  return (
    <KalenderContentSkeleton
      view={viewState.view}
      selectedDate={viewState.phoneSelection.date}
      monthAnchor={toLocalDateString(viewState.currentDate)}
      isAdminOrManager={isAdminOrManager}
      density={density}
      columns={viewState.view === 'week' ? weekColumns(viewState, todayIso) : undefined}
    />
  );
}

function calendarReadFailure(
  calendarStale: boolean,
  parkingFailed: boolean,
  unavailable: CalendarViewState['view'] | null,
  staleWeek: boolean,
): string | null {
  if (unavailable === 'week' && !parkingFailed)
    return 'Der Plan konnte nicht geladen werden. Du kannst weiterhin zu einem anderen Zeitraum wechseln.';
  if (unavailable)
    return parkingFailed
      ? 'Kalender und Parkplatz konnten nicht geladen werden. Die Navigation bleibt möglich.'
      : 'Kalender konnte nicht geladen werden. Die Termine und Arbeitszeiten für diesen Zeitraum konnten nicht geladen werden. Die Navigation bleibt möglich.';
  if (!calendarStale && !parkingFailed) return null;
  if (!calendarStale)
    return 'Der Parkplatz konnte nicht aktualisiert werden. Du kannst den Kalender weiter nutzen.';
  if (parkingFailed)
    return 'Kalender und Parkplatz konnten nicht aktualisiert werden. Du siehst den letzten bekannten Stand.';
  const detail = staleWeek ? 'Du siehst den letzten Stand.' : 'Angezeigt wird der letzte bekannte Stand.';
  return `Der Kalender konnte nicht aktualisiert werden. ${detail}`;
}

/** What the week board, the day view and the month all take. */
function everyViewProps(
  props: Pick<
    CalendarSurfaceProps,
    'todayIso' | 'viewScope' | 'data' | 'mutations' | 'surfaceActions' | 'parkFlow' | 'verticalScroller'
  >,
) {
  return {
    todayIso: props.todayIso,
    jobs: props.viewScope.filteredJobs,
    holidays: props.data.range.holidays,
    mutations: props.mutations,
    actions: props.surfaceActions,
    parkingContexts: props.data.parkingContexts,
    onParkedContextMissing: props.parkFlow.handleParkedContextMissing,
    verticalScroller: props.verticalScroller,
  };
}

/** Keep the phone's member scope, but apply the layer switches after grouping by day and person. */
function dayContent({
  phone,
  viewState,
  viewScope,
  data,
  isAdminOrManager,
  currentUserId,
}: CalendarSurfaceProps) {
  const { filteredJobs, filteredEntries, selectedMemberIds } = viewScope;
  const scope = { isManager: isAdminOrManager, currentUserId, selectedMemberIds };
  const hideJobs = phone && !viewState.preferences.showJobs;
  const hideHours = phone && !viewState.showWorkingHours;
  return {
    jobs: hideJobs ? scopedJobs(data.range.jobs, true, { ...scope, view: 'day' }) : filteredJobs,
    entries: hideHours ? scopedEntries(data.range.entries, true, scope) : filteredEntries,
    hiddenLayers: {
      ...(hideJobs && { job: () => viewState.updatePreferences({ showJobs: true }) }),
      ...(hideHours && { block: () => viewState.setShowWorkingHours(true) }),
    },
  };
}

/** The week board, the day view or the month, fed by the one range owner and the one optimistic owner. */
function CalendarSurface(props: CalendarSurfaceProps): React.JSX.Element {
  const { viewState, viewScope, data, phone, organizationSettings, currentUserId, currentUserRole } = props;
  const { isAdminOrManager, onSessionClick } = props;
  const { currentDate, view, preferences } = viewState;
  const { board, entries, vacation, sickness, changeRequestMap } = data.range;
  // The Berufsschule days come with the board's capacity days, so they need no read of their own.
  const school = useMemo(() => schoolCalendarEntries(board), [board]);
  const everyView = everyViewProps(props);
  if (view === 'week')
    return (
      <Plantafel
        {...everyView}
        {...boardWeekAnchor(viewState, props.todayIso)}
        phoneSelection={viewState.phoneSelection}
        preferences={preferences}
        showActualTime={viewScope.showActualTime}
        board={board}
        entries={entries}
        vacation={vacation}
        sickness={sickness}
        school={school}
        onIsolateRow={(employeeRecordId) => isolateBoardRow(employeeRecordId, board, viewScope, viewState)}
        onResetFilters={() => viewState.updatePreferences(CALENDAR_FILTER_RESET)}
        phone={phone}
      />
    );
  if (view === 'day')
    return (
      <DayView
        {...everyView}
        {...dayContent(props)}
        phone={phone}
        date={currentDate}
        zoom={viewState.dayZoom}
        onZoomChange={viewState.setDayZoom}
        members={viewScope.filteredMembers}
        board={board}
        organizationSettings={organizationSettings}
        currentUserId={currentUserId}
        currentUserRole={currentUserRole}
        changeRequestMap={changeRequestMap}
        onSessionClick={onSessionClick}
        onResetFilters={() => viewState.updatePreferences(CALENDAR_FILTER_RESET)}
      />
    );
  return (
    <MonthView
      {...everyView}
      boardRows={board.rows}
      memberUserIds={viewScope.selectedMemberIds}
      date={currentDate}
      entries={viewScope.filteredEntries}
      members={viewScope.filteredMembers}
      vacation={vacation}
      sickness={sickness}
      school={school}
      organizationSettings={organizationSettings}
      currentUserId={currentUserId}
      currentUserRole={currentUserRole}
      isAdminOrManager={isAdminOrManager}
      onOpenDay={viewState.handleOpenDay}
      onSessionClick={onSessionClick}
    />
  );
}

/** Shows the row's person alone, or every member again when that person is already the only one selected. */
function isolateBoardRow(
  employeeRecordId: string,
  board: CalendarBoardContext,
  viewScope: CalendarViewScope,
  viewState: CalendarViewState,
): void {
  const row = board.rows.find((entry) => entry.employeeRecordId === employeeRecordId);
  const selectedMemberIds = viewScope.selectedMemberIds;
  if (row?.userId)
    viewState.updatePreferences({
      memberUserIds:
        selectedMemberIds?.length === 1 && selectedMemberIds[0] === row.userId ? null : [row.userId],
    });
}

// A repeated jump in the same week still scrolls. An uncovered window waits
// for the ready render, when the requested day actually belongs to the board.
function useTodayJump(
  ref: React.RefObject<HTMLDivElement | null>,
  { todayIso, viewState: { todayJump, view } }: CalendarSurfaceProps,
  ready: boolean,
) {
  const last = useRef<Date | null>(null);
  const announce = useCalendarAnnounce();
  useLayoutEffect(() => {
    const root = ref.current;
    if (
      !root ||
      !ready ||
      !todayJump ||
      todayJump === last.current ||
      !isCurrentCalendarPeriod(todayJump, 'day', todayIso)
    )
      return;
    last.current = todayJump;
    const section = root.querySelector<HTMLElement>(
      `[data-calendar-day="${todayIso}"],[data-month-cell="${todayIso}"]`,
    );
    const column = root.querySelector<HTMLElement>(`[data-board-column="${todayIso}"]`);
    const target = section ?? root;
    target.focus({ preventScroll: true });
    if (section) section.scrollIntoView({ block: view === 'month' ? 'center' : 'start', inline: 'nearest' });
    else {
      root.scrollTop = 0;
      // The day timeline owns its hour offset, even on a repeated jump to the same date.
      if (view === 'week') root.scrollLeft = 0;
      column?.scrollIntoView({ inline: 'center', block: 'nearest' });
    }
    announce(`Heute, ${formatGermanDate(todayIso)}`);
  }, [ref, ready, todayJump, todayIso, view, announce]);
}
