'use client';

import { useContext, useMemo } from 'react';
import { KalenderContentSkeleton } from '@/components/loading-states/kalender-content-skeleton';
import { CalendarGrid, CalendarGridHead } from '@/components/shared/calendar-grid';
import {
  CalendarGridNotice,
  CalendarPane,
  CalendarPhoneFrame,
  CalendarPlanNotice,
  CalendarPlanPart,
  CalendarPlanRow,
  CalendarPlanText,
} from '@/components/shared/calendar-plan';
import { VisitLegend } from '@/components/shared/calendar-visit';
import { useHydrated } from '@/hooks/use-hydrated';
import { useServerAction } from '@/hooks/use-server-action';
import type { CalendarBoardContext } from '@/lib/calendar/board';
import { boardColumns } from '@/lib/calendar/board-layout';
import { schoolCalendarEntries } from '@/lib/calendar/board-model';
import { scopedBoard, scopedEntries, scopedJobs } from '@/lib/calendar/member-scope';
import { CALENDAR_FILTER_RESET } from '@/lib/calendar/preferences';
import type { OrgRole } from '@/lib/roles';
import type { OrganizationTimeTrackingSettings } from '@/lib/time-tracking/settings';
import type { WorkSession } from '@/lib/time-tracking/types';
import { loadingPhoneWeek, PhoneDates } from './board/phone-week-parts';
import { knownDayLabel } from '@/lib/calendar/header-labels';
import { calendarAnchorDate } from '@/lib/calendar/navigation';
import { toLocalDateString } from '@/lib/utils';
import { Plantafel } from './board/plantafel';
import type { CalendarSurfaceActions } from './board/types';
import { CalendarColumn, CalendarQueueContext } from '@/components/shared/calendar-page';
import { DayView } from './day-view/day-view';
import { MonthView } from './month-view/month-view';
import type { CalendarMutations } from './mutations/use-calendar-mutations';
import { DispatchPanel } from './dispatch-panel';
import { ParkplatzPanel } from './parkplatz-panel';
import type { CalendarData } from './use-calendar-data';
import { useSetDialogs } from './calendar-open-dialogs';
import type { CalendarPanels } from './use-calendar-overlays';
import type { CalendarViewScope } from './use-calendar-view-scope';
import type { CalendarViewState } from './use-calendar-view-state';
import { useTodayJump } from './use-today-jump';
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
  panels: CalendarPanels;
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
  const { panels, scrollContainerRef, isLoading, isReloading, calendarStale, showUnavailable, ...surface } =
    props;
  useTodayJump(scrollContainerRef, surface, !isLoading && !isReloading && !showUnavailable && !calendarStale);
  const { parkFlowRef, setParkingContextJob, setScheduleParkedJob } = surface.parkFlow;
  const unconfirmed = surface.data.range.isUnconfirmed || surface.data.parkedJobsUnconfirmed;
  const { parkingFailed } = surface.data;
  const { inPanel, staleWeek, readError } = useCalendarNotice(props);
  const queue = useContext(CalendarQueueContext);
  const setDialogs = useSetDialogs();
  const holdWeek = queue?.inert;
  const inert = (isReloading || calendarStale) && !holdWeek;
  return (
    <>
      {!showUnavailable && !staleWeek && !inPanel && readError}
      {/* Each panel sits beside the calendar on a desktop, so the board keeps every column reachable. */}
      <CalendarPlanRow stale={staleWeek} unconfirmed={unconfirmed}>
        <CalendarColumn>
          {staleWeek && !queue?.phone && readError}
          <CalendarPane
            week={surface.viewState.view === 'week'}
            phoneQueue={!!queue?.phone}
            busy={isReloading}
            inert={inert}
            scrollerRef={scrollContainerRef}
          >
            <CalendarPlan
              surface={surface}
              isLoading={isLoading}
              showUnavailable={showUnavailable}
              error={showUnavailable && !inPanel ? readError : null}
            />
          </CalendarPane>
        </CalendarColumn>
        {surface.isAdminOrManager && panels.dispatchPanelOpen && (
          <DispatchPanel
            onClose={() => panels.setDispatchPanelOpen(false)}
            onChanged={surface.data.handleSilentRefresh}
          />
        )}
        {surface.isAdminOrManager && panels.parkplatzOpen && (
          <ParkplatzPanel
            error={inPanel ? readError : null}
            loading={!parkingFailed && surface.data.parkingLoading}
            jobs={surface.viewScope.filteredParkedJobs}
            onClose={() => panels.setParkplatzOpen(false)}
            memberNames={surface.viewScope.memberNameMap}
            parkingContexts={surface.data.parkingContexts}
            onEditContext={(job) => {
              parkFlowRef.current = null;
              setParkingContextJob(job);
            }}
            onDispatchJob={(job) => setDialogs({ parkedDispatchJob: job })}
            onScheduleJob={(job) => setScheduleParkedJob(job)}
          />
        )}
      </CalendarPlanRow>
      {staleWeek && queue?.phone && readError}
    </>
  );
}

function useCalendarNotice({
  calendarStale,
  showUnavailable,
  viewState,
  panels,
  data,
  isAdminOrManager,
  scrollContainerRef,
}: CalendarBodyProps) {
  const queue = useContext(CalendarQueueContext);
  const retry = useServerAction(data.handleManualRefresh);
  // A phone panel covers the calendar. Show the one retry there while it is open.
  const inPanel = data.parkingFailed && panels.parkplatzOpen;
  const staleWeek = calendarStale && isAdminOrManager && viewState.view === 'week' && !inPanel;
  const unavailable = showUnavailable ? viewState.view : null;
  const title = calendarReadFailure(calendarStale, data.parkingFailed, unavailable, staleWeek);
  const inset = inPanel || unavailable === 'week';
  const readError = title ? (
    <CalendarPlanNotice
      place={staleWeek ? (queue?.phone ? 'stale-phone' : 'stale') : inset ? 'pane' : 'page'}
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
    <FailedSurface surface={surface} error={error} />
  ) : isLoading ? (
    <LoadingSurface surface={surface} />
  ) : (
    <CalendarSurface surface={surface} />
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
        <CalendarPhoneFrame>
          <LoadingSurface surface={surface} />
        </CalendarPhoneFrame>
      )}
      {/* Detach both parts together so the queue can measure focus before the dates disappear. */}
      {queue?.inert && (
        <CalendarPlanPart>
          <PhoneDates
            columns={weekColumns(viewState, todayIso)}
            loading="rows"
            selectedDate={viewState.phoneSelection.date}
          />
        </CalendarPlanPart>
      )}
      {/* Keep the queue outside the inert plan without moving it above the date strip. */}
      <CalendarPlanPart inert={queue?.inert} phoneHidden={firstWeek || firstDay}>
        {content}
      </CalendarPlanPart>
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

function FailedSurface({ surface, error }: { surface: CalendarSurfaceProps; error: React.ReactNode }) {
  const { phone, viewState, todayIso, data } = surface;
  const columns = viewState.view === 'week' ? weekColumns(viewState, todayIso) : null;
  const notice = error ?? <CalendarPlanText>Kalender konnte nicht geladen werden.</CalendarPlanText>;
  if (!columns) return notice;
  if (!phone)
    return (
      <>
        <VisitLegend />
        <CalendarGrid columns={columns} role="table" aria-label="Wochentage">
          <CalendarGridHead columns={columns} loading="rows" />
        </CalendarGrid>
        <CalendarGridNotice>{notice}</CalendarGridNotice>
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
function LoadingSurface({ surface }: { surface: CalendarSurfaceProps }): React.JSX.Element {
  const { viewState, todayIso, isAdminOrManager, data, currentUserId } = surface;
  const { density } = viewState.preferences;
  return (
    <KalenderContentSkeleton
      view={viewState.view}
      selectedDate={viewState.phoneSelection.date}
      monthAnchor={toLocalDateString(viewState.currentDate)}
      dayLabel={
        isAdminOrManager
          ? undefined
          : knownDayLabel(data.range, currentUserId, toLocalDateString(viewState.currentDate))
      }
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
    jobs: hideJobs
      ? scopedJobs(data.range.jobs, true, { ...scope, view: 'day', people: viewScope.people })
      : filteredJobs,
    entries: hideHours ? scopedEntries(data.range.entries, true, scope) : filteredEntries,
    hiddenLayers: {
      ...(hideJobs && { job: () => viewState.updatePreferences({ showJobs: true }) }),
      block: hideHours,
    },
  };
}

function WeekSurface({
  surface,
  school,
}: {
  surface: CalendarSurfaceProps;
  school: ReturnType<typeof schoolCalendarEntries>;
}): React.JSX.Element {
  const { viewState, viewScope, data, phone, todayIso, mutations, surfaceActions, verticalScroller } =
    surface;
  const { preferences } = viewState;
  const { board, entries, holidays, vacation, sickness } = data.range;
  const { anchorIso, revealToday } = boardWeekAnchor(viewState, todayIso);
  return (
    <Plantafel
      todayIso={todayIso}
      jobs={viewScope.filteredJobs}
      holidays={holidays}
      mutations={mutations}
      actions={surfaceActions}
      parkingContexts={data.parkingContexts}
      onParkedContextMissing={surface.parkFlow.handleParkedContextMissing}
      verticalScroller={verticalScroller}
      anchorIso={anchorIso}
      revealToday={revealToday}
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
}

/** The week board, the day view or the month, fed by the one range owner and the one optimistic owner. */
function CalendarSurface({ surface }: { surface: CalendarSurfaceProps }): React.JSX.Element {
  const { viewState, viewScope, data, phone, organizationSettings, currentUserId, currentUserRole } = surface;
  const { isAdminOrManager, onSessionClick, todayIso, mutations, surfaceActions, verticalScroller } = surface;
  const { currentDate, view } = viewState;
  const { board, holidays, vacation, sickness, changeRequestMap } = data.range;
  const { handleParkedContextMissing } = surface.parkFlow;
  // The Berufsschule days come with the board's capacity days, so they need no read of their own.
  const school = useMemo(() => schoolCalendarEntries(board), [board]);
  const selected = viewScope.selectedMemberIds;
  const scoped = useMemo(
    () => scopedBoard({ rows: board.rows, vacation, sickness, school }, view === 'week' ? null : selected),
    [board.rows, vacation, sickness, school, view, selected],
  );
  if (view === 'week') return <WeekSurface surface={surface} school={school} />;
  if (view === 'day') {
    const day = dayContent(surface);
    return (
      <DayView
        todayIso={todayIso}
        jobs={day.jobs}
        entries={day.entries}
        hiddenLayers={day.hiddenLayers}
        holidays={holidays}
        mutations={mutations}
        actions={surfaceActions}
        parkingContexts={data.parkingContexts}
        onParkedContextMissing={handleParkedContextMissing}
        verticalScroller={verticalScroller}
        phone={phone}
        date={currentDate}
        zoom={viewState.dayZoom}
        onZoomChange={viewState.setDayZoom}
        members={viewScope.filteredMembers}
        board={{ ...board, rows: scoped.rows }}
        organizationSettings={organizationSettings}
        currentUserId={currentUserId}
        currentUserRole={currentUserRole}
        changeRequestMap={changeRequestMap}
        onSessionClick={onSessionClick}
        onResetFilters={() => viewState.updatePreferences(CALENDAR_FILTER_RESET)}
      />
    );
  }
  return (
    <MonthView
      todayIso={todayIso}
      jobs={viewScope.filteredJobs}
      holidays={holidays}
      mutations={mutations}
      actions={surfaceActions}
      parkingContexts={data.parkingContexts}
      onParkedContextMissing={handleParkedContextMissing}
      verticalScroller={verticalScroller}
      boardRows={board.rows}
      memberUserIds={viewScope.selectedMemberIds}
      date={currentDate}
      entries={viewScope.filteredEntries}
      members={viewScope.filteredMembers}
      vacation={scoped.vacation}
      sickness={scoped.sickness}
      school={scoped.school}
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
