'use client';

import { useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';
import { PageHeaderActions } from '@/components/shared/page-action';
import { VisitLegend } from '@/components/shared/calendar-visit';
import { CalendarGrid, CalendarGridHead, CalendarGridRows } from '@/components/shared/calendar-grid';
import { EmptyState } from '@/components/ui/empty-state';
import { useHydrated } from '@/hooks/use-hydrated';
import { cn } from '@/lib/utils';
import type { CalendarBoardContext } from '@/lib/calendar/board';
import { boardArrowTarget } from '@/lib/calendar/board-row-filters';
import type { CalendarPreferences } from '@/lib/calendar/preferences';
import type { CalendarJob } from '@/lib/jobs/types';
import type { OrganizationHolidayCalendar } from '@/lib/personnel/targets';
import type { SchoolCalendarEntry } from '@/lib/calendar/board-model';
import type { SicknessCalendarEntry } from '@/lib/sickness/actions';
import type { TimeEntry } from '@/lib/time-tracking/types';
import type { VacationCalendarEntry } from '@/lib/vacation/calendar-actions';
import type { JobParkingContext } from '@/lib/parking/types';
import { useCalendarDrag, useDragSurface } from '../drag-engine/drag-engine';
import type { CalendarMutations } from '../mutations/use-calendar-mutations';
import { CALENDAR_LAYER_CLASS } from '../surface/layers';
import { useClock, useNowTick } from '../surface/use-now-tick';
import { useBoardHeaderLabels } from './board-header';
import { useBoardAbsences } from '../board-absences-context';
import { BoardRow, type BoardRowProps } from './board-row';
import { BoardTeamHeader } from './board-team-header';
import { CalendarPhoneQueueSlot } from '@/components/shared/calendar-page';
import { loadingPhoneWeek, type PhoneSelection } from './phone-week-parts';
import { EmbeddedCalendarContext } from '../embedded-calendar-context';
import { PhoneBoard, phoneWeekPreview } from './phone-board';
import type { CalendarSurfaceActions } from './types';
import { useBoardSurface } from './use-board-surface';
import { usePlantafelModel, type PlantafelModel } from './use-plantafel-model';

export type PlantafelProps = {
  phoneSelection: PhoneSelection;
  revealToday?: boolean;
  anchorIso: string;
  todayIso: string;
  preferences: CalendarPreferences;
  showActualTime: boolean;
  board: CalendarBoardContext;
  jobs: CalendarJob[];
  entries: TimeEntry[];
  vacation: VacationCalendarEntry[];
  sickness: SicknessCalendarEntry[];
  school: SchoolCalendarEntry[];
  holidays: OrganizationHolidayCalendar;
  mutations: CalendarMutations;
  parkingContexts: ReadonlyMap<string, JobParkingContext> | null;
  onParkedContextMissing: () => void;
  actions: CalendarSurfaceActions;
  verticalScroller: () => HTMLElement | null;
  onIsolateRow: (employeeRecordId: string) => void;
  /** Clears the member, team, dispatch, conflict and search filters. */
  onResetFilters: () => void;
  /** Phone width: every visible row renders as one group per day, never a cropped grid. */
  phone: boolean;
};

/**
 * One stable handler that calls the latest row isolation. The calendar passes
 * a new function on every render, such as the one an opened card causes, and
 * a new handler would render every memoized row again.
 */
function useStableIsolate(
  onIsolateRow: (employeeRecordId: string) => void,
): (employeeRecordId: string) => void {
  const latest = useRef(onIsolateRow);
  useLayoutEffect(() => {
    latest.current = onIsolateRow;
  });
  return useCallback((employeeRecordId: string) => latest.current(employeeRecordId), []);
}

/** Focus returns to the moved card once the drop settled in the DOM. */
function focusBoardCard(
  root: HTMLElement | null,
  occurrenceId: string,
  employeeRecordId: string | null,
): void {
  const selector = `[data-calendar-card][data-occurrence-id="${occurrenceId}"]${employeeRecordId ? `[data-employee-record-id="${employeeRecordId}"]` : ''}`;
  // eslint-disable-next-line no-restricted-syntax -- focus return to a moved card on the board, not a validation path
  root?.querySelector<HTMLElement>(selector)?.focus();
}

/** Arrow keys move between cells; Tab reaches the cards. */
function moveCellFocus(event: React.KeyboardEvent<HTMLDivElement>, root: HTMLElement | null): void {
  if (!(event.target instanceof Element)) return;
  const cell = event.target.closest<HTMLElement>('[data-board-cell]');
  if (!cell) return;
  const next = boardArrowTarget(event.key, Number(cell.dataset.rowIndex), Number(cell.dataset.columnIndex));
  if (!next) return;
  const element = root?.querySelector<HTMLElement>(
    `[data-board-cell][data-row-index="${next[0]}"][data-column-index="${next[1]}"]`,
  );
  if (element) {
    event.preventDefault();
    element.focus();
  }
}

/** What every row of the board shares; a row adds its own model, index and jobs. */
type BoardRowShared = Omit<BoardRowProps, 'model' | 'rowIndex' | 'jobs' | 'overlaps' | 'running'>;

function sharedRowProps(
  { vacation, sickness, school, preferences, actions }: PlantafelProps,
  model: PlantafelModel,
  view: Pick<BoardRowShared, 'nowMs' | 'startDrag' | 'hoveredOccurrenceId' | 'onHoverLink' | 'isolate'>,
): BoardRowShared {
  return {
    ...view,
    columns: model.columns,
    vacation,
    sickness,
    school,
    days: model.days,
    planned: model.planned,
    workDays: model.workDays,
    actual: model.actual,
    dispatch: model.dispatch,
    materialDemandJobIds: model.materialDemandJobIds,
    compact: preferences.density === 'compact',
    actions,
  };
}

/** Only the office groups rows. Arrow keys count visible people across team boundaries. */
function boardRows(
  { groups, rowModels, jobsByRow, overlaps, running }: PlantafelModel,
  collapsedTeams: ReadonlySet<string>,
  setCollapsedTeams: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>,
  shared: BoardRowShared,
): React.JSX.Element[] {
  function renderRow(model: BoardRowProps['model'], rowIndex: number) {
    return (
      <BoardRow
        key={model.key}
        {...shared}
        model={model}
        rowIndex={rowIndex}
        jobs={jobsByRow.get(model.key) ?? []}
        overlaps={overlaps.rows.get(model.key)}
        running={running.get(model.key)}
      />
    );
  }
  if (!shared.actions.isManager) return rowModels.map(renderRow);

  let rowIndex = 0;
  return groups.map((group) => {
    const collapsed = collapsedTeams.has(group.key);
    return (
      <div key={group.key} data-board-team={group.key}>
        {group.key !== 'unassigned' && (
          <BoardTeamHeader group={group} collapsed={collapsed} setCollapsedTeams={setCollapsedTeams} />
        )}
        {!collapsed && group.rows.map((model) => renderRow(model, rowIndex++))}
      </div>
    );
  });
}

const NO_COLLAPSED_TEAMS: ReadonlySet<string> = new Set();

/** The Plantafel's state, derived data and drag surface, in the order the board renders them. */
function usePlantafelView(props: PlantafelProps) {
  const { anchorIso, holidays, actions } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const { startDrag } = useCalendarDrag();
  const [collapsedTeams, setCollapsedTeams] = useState(NO_COLLAPSED_TEAMS);
  const [hoveredOccurrenceId, setHoveredOccurrenceId] = useState<string | null>(null);
  const nowTick = useNowTick();
  const clock = useClock();
  const isolateRow = useStableIsolate(props.onIsolateRow);

  const model = usePlantafelModel({
    ...props,
    // The phone needs recorded work to rule out free days even when the totals are hidden.
    showActualTime: props.phone || props.showActualTime,
    nowTick,
    isManager: actions.isManager,
    collapsedTeams: actions.isManager ? collapsedTeams : NO_COLLAPSED_TEAMS,
  });
  const { columns, days, rowModels } = model;
  const { people } = useBoardAbsences();

  const focusCard = useCallback((occurrenceId: string, employeeRecordId: string | null) => {
    requestAnimationFrame(() => focusBoardCard(rootRef.current, occurrenceId, employeeRecordId));
  }, []);

  const surface = useBoardSurface({
    ...props,
    rootRef,
    highlightRef,
    columns,
    rowModels,
    days,
    nowMs: clock,
    onPark: actions.onPark,
    focusCard,
    people,
  });
  useDragSurface(surface);

  const headerLabels = useBoardHeaderLabels(anchorIso, holidays);

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    moveCellFocus(event, rootRef.current);
  }, []);

  return {
    rootRef,
    highlightRef,
    model,
    headerLabels,
    handleKeyDown,
    collapsedTeams,
    setCollapsedTeams,
    rowView: {
      nowMs: nowTick,
      startDrag,
      hoveredOccurrenceId,
      onHoverLink: setHoveredOccurrenceId,
      isolate: isolateRow,
    },
  };
}

/**
 * No person and no visit is left for the board's filters and search, on either layout. An employee has no filters:
 * their own row is missing in a week outside their employment.
 */
function NoBoardRows({ office, onReset }: { office: boolean; onReset: () => void }): React.JSX.Element {
  if (!office)
    return (
      <EmptyState
        className="px-4"
        title="Keine Wochenansicht für dich"
        reason="Für diese Woche kann der Kalender dich nicht zuordnen."
        nextStep="Wechsle oben mit den Pfeilen zu einer anderen Woche oder frag im Büro nach."
      />
    );
  return (
    <EmptyState
      className="px-4"
      title="Keine Zeilen für diese Auswahl"
      reason="Zu Filtern und Suche passt keine Person und kein Termin."
      onReset={onReset}
    />
  );
}

/** No visit the search matches survives the filters, while rows remain: free cells alone would hide that. */
function NoBoardVisits({ onReset }: { onReset: () => void }): React.JSX.Element {
  return (
    <EmptyState
      className="px-4"
      title="Keine Termine gefunden"
      reason="Zu Suche und Filtern passt kein Termin in diesem Zeitraum."
      onReset={onReset}
    />
  );
}

/**
 * The Plantafel (P1-24a, criteria 1 to 22): people rows against day
 * columns over one to six weeks, one CSS grid per row, capacity per cell,
 * absences and holidays as bars, cards with the dispatch chip, and every
 * drop through the shared engine and the optimistic owner.
 */
export function Plantafel(props: PlantafelProps): React.JSX.Element {
  const { preferences, actions, phone } = props;
  const view = usePlantafelView(props);
  const embedded = useContext(EmbeddedCalendarContext);
  const firstFrame = !useHydrated();
  const { rootRef, highlightRef, model, headerLabels, handleKeyDown, collapsedTeams, setCollapsedTeams } =
    view;
  const { columns, rowModels } = model;

  const conflicts = model.overlaps.count;
  const conflictLabel = conflicts ? `${conflicts} ${conflicts === 1 ? 'Konflikt' : 'Konflikte'}` : null;
  if (phone) {
    // Without rows the phone list would call every day free; it shows what the filters hid instead.
    if (rowModels.length === 0)
      return <NoBoardRows office={actions.isManager} onReset={props.onResetFilters} />;
    // The day list stays, so its absences stay visible; the reset sits above it.
    return (
      <>
        {model.searchHidesVisits && <NoBoardVisits onReset={props.onResetFilters} />}
        <PhoneBoard {...props} model={model} headerLabels={headerLabels} nowMs={view.rowView.nowMs} />
      </>
    );
  }

  const shared = sharedRowProps(props, model, view.rowView);
  const { peopleCount, visitCount } = model.summary;
  const empty = rowModels.length === 0;
  const reset = !empty && model.searchHidesVisits && <NoBoardVisits onReset={props.onResetFilters} />;
  const grid = (
    <>
      <PageHeaderActions>
        {actions.isManager && ` · ${peopleCount} Mitarbeiter`}
        {` · ${visitCount} ${visitCount === 1 ? 'Einsatz' : 'Einsätze'}`}
        {conflictLabel && ` · ${conflictLabel}`}
      </PageHeaderActions>
      <VisitLegend />
      <CalendarGrid
        ref={rootRef}
        role="grid"
        aria-label="Plantafel"
        data-plantafel=""
        data-density={preferences.density}
        columns={columns}
        onKeyDown={handleKeyDown}
      >
        <CalendarGridHead columns={columns} labels={headerLabels} />
        <CalendarGridRows columns={columns}>
          {boardRows(model, collapsedTeams, setCollapsedTeams, shared)}
        </CalendarGridRows>
        <div
          ref={highlightRef}
          hidden
          aria-hidden="true"
          data-board-highlight=""
          data-state="valid"
          className={cn(
            'pointer-events-none absolute left-0 top-0 rounded-sm ring-2 ring-inset will-change-transform data-[state=valid]:bg-calendar-drop-valid data-[state=valid]:ring-success data-[state=refused]:bg-calendar-drop-refused data-[state=refused]:ring-destructive',
            CALENDAR_LAYER_CLASS.overlay,
          )}
        />
      </CalendarGrid>
      {embedded && reset}
    </>
  );
  const preview =
    firstFrame &&
    (empty ? (
      <CalendarPhoneQueueSlot empty />
    ) : embedded ? (
      loadingPhoneWeek(columns, 6, props.phoneSelection.date)
    ) : (
      phoneWeekPreview({ ...props, model, headerLabels, nowMs: view.rowView.nowMs })
    ));
  const content = (
    <>
      {preview}
      <div className={firstFrame ? 'hidden sm:block' : 'contents'}>{grid}</div>
      {!embedded && reset}
      {empty && <NoBoardRows office={actions.isManager} onReset={props.onResetFilters} />}
    </>
  );
  // In the standalone week one reset follows the desktop grid but precedes the phone list.
  if (embedded) return content;
  return <div className={preview && reset ? 'flex flex-col' : 'contents'}>{content}</div>;
}
