'use client';

import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { KalenderContentSkeleton } from '@/components/loading-states/kalender-content-skeleton';
import {
  CalendarGrid,
  CalendarGridHead,
  CALENDAR_WEEK_SCROLL_STYLE,
} from '@/components/shared/calendar-grid';
import { VisitLegend } from '@/components/shared/calendar-visit';
import { useServerAction } from '@/hooks/use-server-action';
import { ScrollRegion } from '@/components/ui/scroll-region';
import { SectionError } from '@/components/ui/section-error';
import type { CalendarBoardContext } from '@/lib/calendar/board';
import { boardColumns } from '@/lib/calendar/board-layout';
import { schoolCalendarEntries } from '@/lib/calendar/board-model';
import { CALENDAR_FILTER_RESET } from '@/lib/calendar/preferences';
import type { OrgRole } from '@/lib/roles';
import type { OrganizationTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { WorkSession } from '@/lib/time-tracking/types';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { CALENDAR_LAYER_CLASS } from './surface/layers';
import { useCalendarAnnounce } from './surface/live-region';
import { loadingPhoneWeek, PHONE_DAY_OFFSET, PhoneDates } from './board/phone-week-parts';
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
export function CalendarBody({
  overlays,
  scrollContainerRef,
  isLoading,
  isReloading,
  calendarStale,
  showUnavailable,
  ...surface
}: CalendarBodyProps): React.JSX.Element {
  useTodayJump(scrollContainerRef, surface, !isLoading && !isReloading && !showUnavailable && !calendarStale);
  const { parkFlowRef, setParkingContextJob, setScheduleParkedJob } = surface.parkFlow;
  const unconfirmed = surface.data.range.isUnconfirmed || surface.data.parkedJobsUnconfirmed;
  const { parkingFailed } = surface.data;
  // The phone panel covers the calendar. Move the one retry into the panel while it is open.
  const inPanel = parkingFailed && overlays.parkplatzOpen;
  const inert = isReloading || calendarStale;
  const queue = useContext(CalendarQueueContext);
  const holdWeek = queue?.inert;
  const stalePhone = holdWeek && calendarStale && !inPanel;
  const unavailable = showUnavailable ? surface.viewState.view : null;
  const inPlan = showUnavailable || stalePhone;
  const readError = useCalendarNotice({
    title: calendarReadFailure(calendarStale, parkingFailed, unavailable),
    staleWeek: calendarStale && surface.isAdminOrManager && surface.viewState.view === 'week' && !inPanel,
    inset: inPanel || unavailable === 'week',
    refresh: surface.data.handleManualRefresh,
    focusOnRetry: stalePhone || (queue?.active && showUnavailable) ? scrollContainerRef : null,
  });
  return (
    <>
      {!inPlan && !inPanel && readError}
      {/* Each panel sits beside the calendar on a desktop, so the board keeps every column reachable. */}
      <div className="flex min-h-0 flex-1" {...unconfirmedMarker(unconfirmed)}>
        <CalendarColumn>
          <ScrollRegion
            name="calendar"
            axes="both"
            focusable={{ label: 'Kalenderansicht' }}
            className={cn('flex-1 overscroll-none transition-opacity', inert && !holdWeek && 'opacity-60')}
            data-calendar-scroll-container=""
            style={surface.viewState.view === 'week' ? CALENDAR_WEEK_SCROLL_STYLE : undefined}
            aria-busy={isReloading || undefined}
            inert={(inert && !holdWeek) || undefined}
            ref={scrollContainerRef}
          >
            <CalendarPlan
              surface={surface}
              isLoading={isLoading}
              showUnavailable={showUnavailable}
              error={inPlan && !inPanel ? readError : null}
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
    </>
  );
}

function useCalendarNotice({
  title,
  staleWeek,
  inset,
  refresh,
  focusOnRetry,
}: {
  title: string | null;
  staleWeek: boolean;
  inset: boolean;
  refresh: CalendarData['handleManualRefresh'];
  focusOnRetry: CalendarBodyProps['scrollContainerRef'] | null;
}) {
  const retry = useServerAction(refresh);
  if (!title) return null;
  // A stale plan is inert. Keep focus in its notice until the plan can receive it.
  const Notice = staleWeek && !focusOnRetry ? CalendarRetry : SectionError;
  return (
    <Notice
      className={inset ? 'px-4' : 'px-4 sm:px-6 md:px-8 2xl:px-10'}
      title={title}
      onRetry={() => {
        focusOnRetry?.current?.focus({ preventScroll: true });
        void retry.run();
      }}
      retryPending={retry.isPending}
    />
  );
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
  const content = showUnavailable ? (
    <FailedSurface {...surface} error={error} />
  ) : isLoading ? (
    <LoadingSurface {...surface} />
  ) : (
    <CalendarSurface {...surface} />
  );
  if (!queue?.active) return content;
  const { viewState, todayIso } = surface;
  const firstWeek = queue.firstFrame && !isLoading;
  return (
    <>
      {firstWeek && loadingPhoneWeek(weekColumns(viewState, todayIso), 6, viewState.phoneSelection.date)}
      {queue.inert && (
        <HeldPhoneWeek viewState={viewState} todayIso={todayIso} notice={!showUnavailable && error} />
      )}
      {/* Keep the queue outside the inert plan without moving it above the date strip. */}
      <div
        inert={queue.inert}
        className={firstWeek ? 'hidden sm:block' : queue.inert ? 'opacity-60' : 'contents'}
      >
        {content}
      </div>
    </>
  );
}

/** Keep retry below the current queue. When the strip and notice cannot fit
 * together, let the disabled dates scroll away so the entire notice is reachable. */
function HeldPhoneWeek({
  viewState,
  todayIso,
  notice,
}: Pick<CalendarSurfaceProps, 'viewState' | 'todayIso'> & { notice: React.ReactNode }) {
  const [compact, setCompact] = useState(false);
  const alert = useCallback((node: HTMLDivElement | null) => {
    const scroller = node?.parentElement;
    if (!node || !scroller) return;
    const observer = new ResizeObserver(() => {
      setCompact(scroller.clientHeight < PHONE_DAY_OFFSET + node.offsetHeight);
      const overflow = node.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
      if (overflow > 0) scroller.scrollTop += overflow;
    });
    observer.observe(scroller);
    observer.observe(node);
    // The portal fills the queue slot after the strip mounts.
    if (node.previousElementSibling) observer.observe(node.previousElementSibling);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <PhoneDates
        columns={weekColumns(viewState, todayIso)}
        loading="rows"
        selectedDate={viewState.phoneSelection.date}
        scrollWithQueue={compact}
      />
      {notice && (
        <div
          ref={alert}
          className={cn('sticky bg-background', CALENDAR_LAYER_CLASS.sticky)}
          style={{ top: compact ? undefined : PHONE_DAY_OFFSET }}
        >
          {notice}
        </div>
      )}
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
  return 'Der Kalender konnte nicht aktualisiert werden. Angezeigt wird der letzte bekannte Stand.';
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
        phone={phone}
        date={currentDate}
        zoom={viewState.dayZoom}
        onZoomChange={viewState.setDayZoom}
        entries={viewScope.filteredEntries}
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
