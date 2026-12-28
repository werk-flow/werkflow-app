import { Profiler, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { PageHeaderSlot, PageHeaderSlotProvider } from '@/components/shared/page-action';
import { Plantafel } from '@/components/kalender/board/plantafel';
import type { CalendarSurfaceActions } from '@/components/kalender/board/types';
import { DayView } from '@/components/kalender/day-view/day-view';
import { ParkplatzPanel } from '@/components/kalender/parkplatz-panel';
import { MonthView } from '@/components/kalender/month-view/month-view';
import { JobEventPopover, type OpenCard } from '@/components/kalender/job-event-popover';
import { CalendarDragProvider } from '@/components/kalender/drag-engine/drag-engine';
import { useCalendarMutations } from '@/components/kalender/mutations/use-calendar-mutations';
import { CalendarTimeCorrectionDialog } from '@/components/kalender/calendar-time-correction-dialog';
import { CalendarLiveRegion } from '@/components/kalender/surface/live-region';
import { CalendarClockContext } from '@/components/kalender/surface/use-now-tick';
import { useCalendarRangeData } from '@/components/kalender/use-calendar-range-data';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { BannerProvider, useBanner } from '@/components/ui/banner';
import { BoardAbsencesContext, useIndexedBoardAbsences } from '@/components/kalender/board-absences-context';
import type { CalendarBoardContext, CalendarBoardRow } from '@/lib/calendar/board';
import { boardColumns } from '@/lib/calendar/board-layout';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { CalendarColumn, CalendarPage } from '@/components/shared/calendar-page';
import { usePhoneQuery } from '@/components/kalender/use-calendar-layout';
import { KalenderContentSkeleton } from '@/components/loading-states/kalender-content-skeleton';
import { calendarAnchorDate, getCalendarFetchRange } from '@/lib/calendar/navigation';
import { DEFAULT_CALENDAR_PREFERENCES } from '@/lib/calendar/preferences';
import type { CalendarJob } from '@/lib/jobs/types';
import type { SicknessCalendarEntry } from '@/lib/sickness/actions';
import type { VacationCalendarEntry } from '@/lib/vacation/calendar-actions';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { toLocalDateString } from '@/lib/utils';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import { contractJob, CalendarOrganizationContext } from './calendar-service-boundaries';
import { closedHour } from './return-focus-fixture';

/**
 * The three calendar views against the real range owner, the real drag
 * engine and the real optimistic owner; only the writes are held (see
 * calendar-views-service-boundaries.tsx). Each fixture renders one view the
 * way the container does, under a fixed clock (2026-09-08 08:00 Berlin) and with a commit counter.
 */
declare global {
  interface Window {
    calendarViewContract: { commits: number; opened: string[] };
  }
}
window.calendarViewContract = { commits: 0, opened: [] };

const holidays = { holidayRegion: null, holidayRegionHistory: [], closureDays: [] };
const settings = getDefaultTimeTrackingSettings('org-a');
const members = [
  {
    user_id: 'worker',
    first_name: 'Alex',
    last_name: 'Test',
    email: 'worker@example.invalid',
    role: 'employee',
  },
  {
    user_id: 'worker-2',
    first_name: 'Bea',
    last_name: 'Zwei',
    email: 'bea@example.invalid',
    role: 'employee',
  },
];
const rows: CalendarBoardRow[] = [
  {
    employeeRecordId: 'r1',
    userId: 'worker',
    displayName: 'Alex Test',
    role: 'employee',
    hasLogin: true,
    teamId: null,
    teamName: null,
    entryDate: null,
    exitDate: null,
    accessEndDate: null,
  },
  {
    employeeRecordId: 'r2',
    userId: 'worker-2',
    displayName: 'Bea Zwei',
    role: 'employee',
    hasLogin: true,
    teamId: null,
    teamName: null,
    entryDate: null,
    exitDate: null,
    accessEndDate: null,
  },
];
function boardFor(dates: string[], people = rows): CalendarBoardContext {
  return {
    rows: people,
    days: people.flatMap((row) =>
      dates.map((date) => ({
        employeeRecordId: row.employeeRecordId,
        date,
        targetMinutes: 480,
        baseTargetMinutes: 480,
        reason: 'working' as const,
        label: null,
        absence: null,
        pendingVacation: false,
      })),
    ),
    dispatch: [],
    materialDemandJobIds: [],
    rowlessAssignees: [],
  };
}
function visit(
  title: string,
  id: string,
  plannedDate: string,
  plannedTime: string | null,
  recordIds: string[],
  userIds: string[],
): CalendarJob {
  return {
    ...contractJob(title),
    clientName: 'Musterkunde',
    location: 'Musterstraße 12',
    id,
    occurrenceId: id,
    jobId: `job-${id}`,
    plannedDate,
    plannedTime,
    estimatedDurationMinutes: plannedTime ? 60 : null,
    version: 3,
    assignedEmployeeRecordIds: recordIds,
    assignedUserIds: userIds,
    entryKind: 'job_visit',
    timeKind: plannedTime ? 'timed' : 'all_day',
  };
}

function ViewHarness({
  children,
  jobs,
  board,
  needed,
  entries = [],
  cardsOpen = false,
}: {
  children: (input: {
    jobs: CalendarJob[];
    entries: TimeEntry[];
    board: CalendarBoardContext;
    mutations: ReturnType<typeof useCalendarMutations>;
    actions: CalendarSurfaceActions;
    scroller: () => HTMLElement | null;
  }) => React.JSX.Element;
  jobs: CalendarJob[];
  entries?: TimeEntry[];
  board: CalendarBoardContext;
  needed: { start: Date; end: Date };
  /** Opens a card's own popover, as the container does. */
  cardsOpen?: boolean;
}): React.JSX.Element {
  const [openCard, setOpenCard] = useState<OpenCard | null>(null);
  const owner = useCalendarRangeData({
    organizationId: 'org-a',
    identityKey: 'manager:admin',
    needed,
    requiredDatasets: ['jobs', 'board'],
    initial: { range: needed, jobs, board, entries, vacation: [], sickness: [], holidays },
  });
  const { showBanner } = useBanner();
  const jobsRef = useRef(owner.jobs);
  useLayoutEffect(() => {
    jobsRef.current = owner.jobs;
  });
  const [parked, setParked] = useState<CalendarJob[]>([]);
  const pendingPark = useRef<ReturnType<ReturnType<typeof useCalendarMutations>['beginPark']> | null>(null);
  const mutations = useCalendarMutations({
    beginMutation: owner.beginMutation,
    coverSaveEcho: owner.coverSaveEcho,
    updateJobs: owner.updateJobs,
    updateParkedJobs: setParked,
    jobsRef,
    showBanner,
    isScopeActive: () => true,
    requestApproval: async () => null,
    requestPlanningApproval: async () => null,
    silentRefresh: () => {
      void owner.refreshAll();
    },
  });
  const scrollerRef = useRef<HTMLDivElement>(null);
  const scroller = useCallback(() => scrollerRef.current, []);
  const actions: CalendarSurfaceActions = {
    isManager: true,
    onOpenCard: (job, anchor, row, details) => {
      window.calendarViewContract.opened.push(job.title);
      if (cardsOpen) setOpenCard({ job, anchor, row, details });
    },
    onAddEntry: () => {},
    onPark: (job) => {
      const flow = mutations.beginPark(job);
      flow.saved(async () => {});
    },
    closedPeriods: [],
    // The admin's role-default time_approval holder: the manager may correct the workers' blocks.
    approvalHolder: {
      employeeRecordId: 'manager-record',
      userId: 'manager',
      isLastingHolder: true,
      source: { kind: 'role_default', configurationId: null, role: 'admin' },
    },
  };
  return (
    <section aria-label="Kalenderansicht">
      {/* The edit form's picker reads only for an organization id that is a UUID. */}
      <CalendarOrganizationContext.Provider value="00000000-0000-4000-8000-0000000000aa">
        <JobEventPopover
          card={openCard}
          onClose={() => setOpenCard(null)}
          memberNames={{ worker: 'Alex Test', 'worker-2': 'Bea Zwei' }}
          canEditPlanning
          rows={owner.board.rows}
          mutations={mutations}
          onPark={null}
        />
      </CalendarOrganizationContext.Provider>
      {mutations.timeCorrectionDraft && (
        <CalendarTimeCorrectionDialog
          organizationId="org-a"
          draft={mutations.timeCorrectionDraft}
          rows={owner.board.rows}
          onClose={mutations.closeTimeCorrection}
          onSubmitted={() => {}}
        />
      )}
      <button
        type="button"
        onClick={() => {
          const job = owner.jobs[0];
          if (job) pendingPark.current = mutations.beginPark(job);
        }}
      >
        Parken beginnen
      </button>
      <button
        type="button"
        onClick={() => {
          pendingPark.current?.cancelled();
          pendingPark.current = null;
        }}
      >
        Parken abbrechen
      </button>
      <output aria-label="Laufende Speicherung">{owner.isMutating ? 'aktiv' : 'frei'}</output>
      <output aria-label="Geparkt">{parked.length}</output>
      <div
        ref={scrollerRef}
        data-calendar-scroll-container=""
        style={{ height: 600, width: 1100, maxWidth: '100%', overflow: 'auto', position: 'relative' }}
      >
        <Profiler
          id="view"
          onRender={() => {
            window.calendarViewContract.commits += 1;
          }}
        >
          {children({
            jobs: owner.jobs,
            entries: owner.entries,
            board: owner.board,
            mutations,
            actions,
            scroller,
          })}
        </Profiler>
      </div>
    </section>
  );
}

function CalendarFixtureNavigation({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [visible, setVisible] = useState(true);
  const { showBanner } = useBanner();
  return (
    <>
      <button type="button" onClick={() => setVisible(false)}>
        Kalender verlassen
      </button>
      <button
        type="button"
        onClick={() => {
          showBanner({ variant: 'info', message: 'Neuer Bereich', autoDismissMs: null });
          setVisible(false);
        }}
      >
        Mit neuem Hinweis wechseln
      </button>
      {visible ? children : <p>Anderer Bereich</p>}
    </>
  );
}

function Providers({
  children,
  now = FIXED_NOW,
}: {
  children: React.ReactNode;
  now?: number;
}): React.JSX.Element {
  return (
    <CalendarClockContext.Provider value={now}>
      <CalendarOrganizationContext.Provider value="org-a">
        <RealtimeProvider>
          <BannerProvider>
            <CalendarLiveRegion>
              <CalendarDragProvider>
                <PageHeaderSlotProvider>
                  <CalendarFixtureNavigation>{children}</CalendarFixtureNavigation>
                </PageHeaderSlotProvider>
              </CalendarDragProvider>
            </CalendarLiveRegion>
          </BannerProvider>
        </RealtimeProvider>
      </CalendarOrganizationContext.Provider>
    </CalendarClockContext.Provider>
  );
}

/** 2026-09-08 08:00 in Berlin: the fixture's cards at 09:00 are still ahead, the 07:00 one has started. */
const FIXED_NOW = Date.parse('2026-09-08T06:00:00.000Z');
const weekAnchor = new Date(2026, 8, 8, 12);
const weekDates = [
  '2026-09-07',
  '2026-09-08',
  '2026-09-09',
  '2026-09-10',
  '2026-09-11',
  '2026-09-12',
  '2026-09-13',
];
const boardJobs = [
  visit('Prüfauftrag ziehen', 'o1', '2026-09-08', '09:00', ['r1'], ['worker']),
  visit('Begonnener Termin', 'o0', '2026-09-08', '07:00', ['r2'], ['worker-2']),
  { ...visit('Zweiter Besuch', 'o2', '2026-09-10', '09:00', ['r1'], ['worker']), jobId: 'job-o1' },
];
const boardVacation: VacationCalendarEntry[] = [
  {
    id: 'vacation-approved',
    employeeRecordId: 'r1',
    personName: 'Alex Test',
    startDate: '2026-09-11',
    endDate: '2026-09-11',
    dayPortion: 'full',
    status: 'approved',
  },
  {
    id: 'vacation-pending',
    employeeRecordId: 'r2',
    personName: 'Bea Zwei',
    startDate: '2026-09-07',
    endDate: '2026-09-07',
    dayPortion: 'full',
    status: 'pending',
  },
];
const boardSickness: SicknessCalendarEntry[] = [
  {
    id: 'sickness-open',
    employeeRecordId: 'r2',
    personName: 'Bea Zwei',
    startDate: '2026-09-10',
    endDate: '2026-09-11',
    openEnded: true,
    dayPortion: 'full',
  },
];

// werk-flow/werkflow-planning#62: Erik Lindner leaves. In his exit week his row hatches the days after
// 9.9.; in the week after, his row is gone and his visits name him as an assignee without a row.
const leaver: CalendarBoardRow = {
  employeeRecordId: 'r-erik',
  userId: 'worker-erik',
  displayName: 'Erik Lindner',
  role: null,
  hasLogin: false,
  teamId: null,
  teamName: null,
  entryDate: '2020-04-01',
  exitDate: '2026-09-09',
  accessEndDate: '2026-09-10',
};
const leaverJobs = [
  visit('Wartung Erik allein', 'o-solo', '2026-09-10', '09:00', ['r-erik'], ['worker-erik']),
  visit('Heizung zu zweit', 'o-shared', '2026-09-11', '10:00', ['r-erik', 'r2'], ['worker-erik', 'worker-2']),
  visit('Montage Erik ganztägig', 'o-all-day', '2026-09-12', null, ['r-erik'], ['worker-erik']),
];

/** The same people under record ids that the edit form's picker accepts, and a visit to open. */
const cardRows = rows.map((row, index) => ({
  ...row,
  employeeRecordId: `00000000-0000-4000-8000-00000000000${index + 1}`,
}));
const cardJobs = [
  visit(
    'Prüfauftrag ziehen',
    'o1',
    '2026-09-08',
    '09:00',
    cardRows.slice(0, 1).map((row) => row.employeeRecordId),
    ['worker'],
  ),
];
type BoardScenario = 'overlap' | 'none' | 'cards' | 'exit-week' | 'after-exit';
const boardJobsFor: Record<BoardScenario, CalendarJob[]> = {
  none: boardJobs,
  overlap: [
    {
      ...visit('Nachtschicht', 'night', '2026-09-09', '23:00', ['r1'], ['worker']),
      startAt: '2026-09-09T21:00Z',
      endAt: '2026-09-10T00:00Z',
    },
    {
      ...visit('Frühdienst', 'early', '2026-09-10', '01:00', ['r1'], ['worker']),
      startAt: '2026-09-09T23:00Z',
      endAt: '2026-09-10T01:00Z',
    },
    {
      ...visit(
        'Heizung im Dachgeschoss kontrollieren',
        'parallel',
        '2026-09-08',
        '09:00',
        ['r1'],
        ['worker'],
      ),
      startAt: '2026-09-08T07:00Z',
      endAt: '2026-09-08T09:00Z',
      clientName: 'Wohnungsbaugesellschaft am Mühlenbach',
      seriesId: 'series',
    },
    {
      ...visit('Zähler tauschen', 'meters', '2026-09-08', '10:00', ['r1'], ['worker']),
      startAt: '2026-09-08T08:00Z',
      endAt: '2026-09-08T10:00Z',
    },
    {
      ...visit('Wartung', 'wait', '2026-09-08', '12:00', ['r1'], ['worker']),
      startAt: '2026-09-08T10:00Z',
      endAt: '2026-09-08T11:00Z',
      executionState: 'interrupted',
    },
    {
      ...visit('Baustelle', 'live', '2026-09-08', '07:00', ['r2'], ['worker-2']),
      startAt: '2026-09-08T05:00Z',
      endAt: '2026-09-08T07:00Z',
      executionState: 'in_progress',
    },
  ],
  cards: cardJobs,
  'exit-week': [...boardJobs, ...leaverJobs],
  'after-exit': [...boardJobs, ...leaverJobs],
};

function boardForScenario(scenario: BoardScenario): CalendarBoardContext {
  if (scenario === 'cards') return boardFor(weekDates, cardRows);
  const board = boardFor(weekDates);
  if (scenario === 'overlap')
    return {
      ...board,
      materialDemandJobIds: ['job-parallel'],
      dispatch: [{ occurrenceId: 'parallel', employeeRecordId: 'r1', state: 'rueckfrage' }],
    };
  if (scenario === 'after-exit') {
    return {
      ...board,
      rowlessAssignees: [
        {
          employeeRecordId: leaver.employeeRecordId,
          userId: leaver.userId,
          displayName: leaver.displayName,
          entryDate: leaver.entryDate,
          exitDate: '2026-09-04',
          accessEndDate: '2026-09-05',
        },
      ],
    };
  }
  if (scenario === 'none') return board;
  const leaverDays = weekDates.map((date) => {
    const employed = date <= '2026-09-09';
    return {
      employeeRecordId: leaver.employeeRecordId,
      date,
      targetMinutes: employed ? 480 : 0,
      baseTargetMinutes: employed ? 480 : 0,
      reason: employed ? ('working' as const) : ('no_work_day' as const),
      label: null,
      absence: null,
      pendingVacation: false,
    };
  });
  return { ...board, rows: [...board.rows, leaver], days: [...board.days, ...leaverDays] };
}

/** The container's absence and people context, built from the harness's board. */
function WithBoardAbsences({
  board,
  children,
}: {
  board: CalendarBoardContext;
  children: React.ReactNode;
}): React.JSX.Element {
  return <BoardAbsencesContext value={useIndexedBoardAbsences(board)}>{children}</BoardAbsencesContext>;
}

export function CalendarBoardContractFixture(): React.JSX.Element {
  const [scenario, setScenario] = useState<BoardScenario>('none');
  const [compact, setCompact] = useState(false);
  const [search, setSearch] = useState('');
  const [populated, setPopulated] = useState(false);
  const [absent, setAbsent] = useState(false);
  const [date, setDate] = useState('2026-09-07');
  const [phone, setPhone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [horizonWeeks, setHorizonWeeks] = useState<1 | 4>(1);
  const entries: TimeEntry[] = [0, 1].map((index) => {
    const timestamp = `2026-09-08T0${5 + index}:00:00.000Z`;
    return {
      id: `board-time-${index}`,
      userId: 'worker',
      organizationId: 'org-a',
      entryType: index === 0 ? 'clock_in' : 'clock_out',
      timestamp,
      isManual: false,
      jobId: null,
      status: 'approved',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      activityKind: 'work',
    };
  });
  return (
    <Providers>
      <button type="button" onClick={() => setCompact(!compact)}>
        Kompakte Zeilen
      </button>
      <button type="button" onClick={() => setPopulated(true)}>
        Volle Zeile
      </button>
      <button type="button" onClick={() => setAbsent(true)}>
        Abwesenheiten
      </button>
      <button type="button" onClick={() => setPhone(!phone)}>
        Telefonansicht
      </button>
      <button type="button" onClick={() => setLoading(!loading)}>
        Ladeansicht
      </button>
      <button type="button" onClick={() => setHorizonWeeks(horizonWeeks === 1 ? 4 : 1)}>
        {horizonWeeks === 1 ? 'Vier Wochen' : 'Eine Woche'}
      </button>
      <button type="button" onClick={() => setSearch('Prüfauftrag')}>
        Nach Prüfauftrag suchen
      </button>
      <button
        type="button"
        onClick={() => {
          // Another person has moved the visit since: the page still shows 09:00, a read brings 11:00.
          window.calendarContract.plan = {
            jobs: cardJobs.map((job) => ({ ...job, plannedTime: '11:00', version: 5 })),
            board: boardForScenario('cards'),
          };
          setScenario('cards');
        }}
      >
        Karten öffnen
      </button>
      <button type="button" onClick={() => setScenario('overlap')}>
        Gleichzeitige Termine
      </button>
      <button type="button" onClick={() => setScenario('exit-week')}>
        Austrittswoche
      </button>
      <button type="button" onClick={() => setScenario('after-exit')}>
        Woche nach dem Austritt
      </button>
      {scenario === 'overlap' && (
        <div role="status" aria-label="Wochenübersicht">
          <PageHeaderSlot />
        </div>
      )}
      <ViewHarness
        key={scenario}
        cardsOpen={scenario === 'cards' || scenario === 'overlap'}
        jobs={boardJobsFor[scenario]}
        board={boardForScenario(scenario)}
        needed={getCalendarFetchRange(weekAnchor, 'week')}
      >
        {({ jobs, board, mutations, actions, scroller }) => (
          <WithBoardAbsences board={board}>
            {loading && (
              <KalenderContentSkeleton
                view="week"
                isAdminOrManager
                density={compact ? 'compact' : 'comfortable'}
                columns={boardColumns({
                  anchorIso: '2026-09-08',
                  horizonWeeks: 1,
                  hideWeekends: false,
                  todayIso: '2026-09-08',
                })}
              />
            )}
            <Plantafel
              phoneSelection={{ date, select: setDate }}
              anchorIso="2026-09-08"
              todayIso="2026-09-08"
              preferences={{
                ...DEFAULT_CALENDAR_PREFERENCES,
                density: compact ? 'compact' : 'comfortable',
                horizonWeeks,
                search,
              }}
              showActualTime={populated}
              board={board}
              jobs={
                populated
                  ? [
                      ...jobs,
                      {
                        ...visit('Zweiter Auftrag', 'full-day', '2026-09-08', '10:00', ['r1'], ['worker']),
                        estimatedDurationMinutes: 480,
                      },
                    ]
                  : jobs
              }
              entries={
                scenario === 'overlap'
                  ? entries.slice(0, 1).map((entry) => ({
                      ...entry,
                      userId: 'worker-2',
                      jobId: 'job-live',
                      isRunning: true as const,
                    }))
                  : entries
              }
              vacation={absent ? boardVacation : []}
              sickness={absent ? boardSickness : []}
              school={[]}
              holidays={holidays}
              mutations={mutations}
              parkingContexts={new Map()}
              onParkedContextMissing={() => {}}
              actions={actions}
              verticalScroller={scroller}
              onIsolateRow={() => {}}
              onResetFilters={() => {}}
              phone={phone}
            />
          </WithBoardAbsences>
        )}
      </ViewHarness>
    </Providers>
  );
}

/** After Erik Lindner's exit, shared visits still name him beside their other status marks. */
const dayLeaverJobs: CalendarJob[] = [
  {
    ...visit('Entfallener Termin', 'o-cancelled', '2026-09-08', '11:00', ['r1'], ['worker']),
    occurrenceStatus: 'cancelled',
  },
  visit('Frühe Kontrolle', 'o-early', '2026-09-08', '07:00', ['r-erik', 'r1'], ['worker-erik', 'worker']),
  visit(
    'Heizung zu zweit am Tag',
    'o-day-shared',
    '2026-09-08',
    '10:00',
    ['r-erik', 'r2'],
    ['worker-erik', 'worker-2'],
  ),
  visit(
    'Baustelle zu zweit ganztägig',
    'o-day-all-day',
    '2026-09-08',
    null,
    ['r-erik', 'r2'],
    ['worker-erik', 'worker-2'],
  ),
  // A minimum-width card: the warning must stay visible and reachable beside the resize handle.
  {
    ...visit(
      'Kurz zu zweit',
      'o-day-short',
      '2026-09-08',
      '14:00',
      ['r-erik', 'r2'],
      ['worker-erik', 'worker-2'],
    ),
    estimatedDurationMinutes: 2,
  },
];

function dayBoard(withLeaver: boolean): CalendarBoardContext {
  const board = boardFor(['2026-09-08']);
  if (!withLeaver) return board;
  return {
    ...board,
    rowlessAssignees: [
      {
        employeeRecordId: leaver.employeeRecordId,
        userId: leaver.userId,
        displayName: leaver.displayName,
        entryDate: leaver.entryDate,
        exitDate: '2026-09-04',
        accessEndDate: '2026-09-05',
      },
    ],
  };
}

export function CalendarDayContractFixture(): React.JSX.Element {
  const [phone, setPhone] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [withLeaver, setWithLeaver] = useState(false);
  const shortEntries: TimeEntry[] = [0, 2].map((minute, index) => {
    const timestamp = `2026-09-08T05:0${minute}:00.000Z`;
    return {
      id: `short-time-${index}`,
      userId: 'worker-2',
      organizationId: 'org-a',
      entryType: index === 0 ? 'clock_in' : 'clock_out',
      timestamp,
      isManual: false,
      jobId: null,
      status: 'approved',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      activityKind: 'travel',
      sourceKind: 'legacy_entry',
      sourceVersion: timestamp,
    };
  });
  const dayJobs = [
    ...boardJobs,
    {
      ...visit('Kurzer Termin', 'short-visit', '2026-09-08', '12:00', ['r2'], ['worker-2']),
      estimatedDurationMinutes: 2,
    },
    visit('Ganztägige Baustelle', 'all-day-visit', '2026-09-08', null, ['r2'], ['worker-2']),
    ...(withLeaver ? dayLeaverJobs : []),
  ];
  return (
    <Providers>
      <button type="button" onClick={() => setPhone(!phone)}>
        Telefonansicht
      </button>
      <button type="button" onClick={() => setWithLeaver(true)}>
        Mit Ausgeschiedenem
      </button>
      <ViewHarness
        key={String(withLeaver)}
        jobs={dayJobs}
        entries={[
          ...shortEntries,
          ...shortEntries.map((entry) => ({
            ...entry,
            id: 'pending-' + entry.id,
            timestamp: entry.timestamp.replace('T05:', 'T08:'),
            status: 'pending' as const,
          })),
        ]}
        board={dayBoard(withLeaver)}
        needed={getCalendarFetchRange(weekAnchor, 'day')}
      >
        {({ jobs, entries, board, mutations, actions, scroller }) => (
          <WithBoardAbsences board={board}>
            <DayView
              phone={phone}
              date={weekAnchor}
              todayIso="2026-09-08"
              zoom={zoom}
              onZoomChange={setZoom}
              entries={entries}
              jobs={jobs}
              members={members}
              board={board}
              holidays={holidays}
              organizationSettings={settings}
              currentUserId="manager"
              currentUserRole="admin"
              changeRequestMap={{}}
              mutations={mutations}
              actions={actions}
              parkingContexts={new Map()}
              onParkedContextMissing={() => {}}
              onSessionClick={() => {
                window.calendarViewContract.opened.push('Arbeitszeit');
              }}
              verticalScroller={scroller}
              onResetFilters={() => {}}
            />
          </WithBoardAbsences>
        )}
      </ViewHarness>
    </Providers>
  );
}

const monthAnchor = new Date(2026, 5, 15, 12);
const monthJobs = [
  visit('Monatsauftrag', 'm1', '2026-06-15', '09:00', ['r1'], ['worker']),
  ...['Erster', 'Zweiter', 'Dritter', 'Vierter'].map((name, index) => ({
    ...visit(
      `${name} Termin`,
      `m-${index}`,
      '2026-06-17',
      `${String(8 + index).padStart(2, '0')}:00`,
      ['r1'],
      ['worker'],
    ),
    startAt: `2026-06-17T0${6 + index}:00:00Z`,
    endAt: `2026-06-17T${String(8 + index).padStart(2, '0')}:00:00Z`,
    estimatedDurationMinutes: 120,
  })),
];

export function CalendarMonthContractFixture(): React.JSX.Element {
  const [panel, setPanel] = useState(false);
  const [overlap, setOverlap] = useState(false);
  const parked = contractJob('Geparkter Auftrag');
  const parkingContexts = new Map([
    [
      parked.id,
      {
        jobId: parked.id,
        blockerId: 'blocker',
        version: 1,
        reason: 'material' as const,
        note: null,
        responsibleEmployeeRecordId: null,
        responsibleName: null,
        nextReviewDate: null,
        updatedAt: '2026-06-01T10:00:00Z',
      },
    ],
  ]);
  const [day, setDay] = useState<Date>();
  const [loading, setLoading] = useState<'known' | 'unknown'>();
  const [march, setMarch] = useState(false);
  const [crowded, setCrowded] = useState(false);
  const [personal, setPersonal] = useState(false);
  const phone = usePhoneQuery();
  const date = march ? calendarAnchorDate('2026-03-15') : monthAnchor;
  const school = overlap
    ? ['A', 'B', 'C'].map((personName) => ({
        employeeRecordId: personName,
        personName,
        startDate: '2026-06-08',
        endDate: '2026-06-09',
      }))
    : crowded
      ? [{ employeeRecordId: 'r1', personName: 'Alex Test', startDate: '2026-06-16', endDate: '2026-06-18' }]
      : [];
  const board = boardFor(['2026-06-15', '2026-06-16']);
  return (
    <Providers now={Date.parse('2026-06-15T06:00:00.000Z')}>
      <button onClick={() => setPanel(true)}>Parkplatz öffnen</button>
      <button onClick={() => setOverlap(true)}>Überschneidung</button>
      <button onClick={() => setLoading('unknown')}>Ohne Datum laden</button>
      <button onClick={() => setLoading('known')}>Monat laden</button>
      <button onClick={() => setLoading(undefined)}>Monat zeigen</button>
      <button onClick={() => setCrowded(true)}>Mit Abwesenheit</button>
      <button onClick={() => setMarch(true)}>März</button>
      <button onClick={() => setPersonal(true)}>Persönlich</button>
      <div className="flex">
        <CalendarColumn>
          <WithBoardAbsences board={board}>
            <ViewHarness
              cardsOpen={phone}
              jobs={[
                ...monthJobs.map((job) => (job.id === 'm-0' ? { ...job, jobNumber: 'A-125' } : job)),
                {
                  ...visit('Solarthermie', 'locked', '2026-06-03', '09:00', ['r1'], ['worker']),
                  jobNumber: 'A-126',
                },
                {
                  ...visit('Heizkreis', 'numbered', '2026-06-04', '09:00', ['r1'], ['worker']),
                  jobNumber: 'AUF-2026-001',
                },
                {
                  ...visit('Badsanierung', 'span', '2026-06-09', null, ['r1'], ['worker']),
                  endDateExclusive: '2026-06-13',
                },
              ]}
              entries={closedHour('month', '2026-06-03', 6).sourceEntries}
              board={board}
              needed={getCalendarFetchRange(monthAnchor, 'month')}
            >
              {({ jobs, entries, mutations, actions, scroller }) => {
                if (loading)
                  return (
                    <KalenderContentSkeleton
                      view="month"
                      isAdminOrManager
                      monthAnchor={loading === 'known' ? toLocalDateString(date) : undefined}
                    />
                  );
                const shared = {
                  todayIso: '2026-06-15',
                  jobs,
                  entries,
                  members,
                  holidays: crowded
                    ? { ...holidays, closureDays: [{ closureDate: '2026-06-17', label: 'Betriebsruhe' }] }
                    : holidays,
                  organizationSettings: settings,
                  currentUserId: personal ? 'worker' : 'manager',
                  currentUserRole: personal ? ('employee' as const) : ('admin' as const),
                  isAdminOrManager: !personal,
                  mutations,
                  actions: { ...actions, isManager: !personal },
                  parkingContexts,
                  onParkedContextMissing: () => {},
                  onSessionClick: () => {},
                  verticalScroller: scroller,
                };
                if (day)
                  return (
                    <DayView
                      {...shared}
                      date={day}
                      phone={phone}
                      board={board}
                      zoom={1}
                      onZoomChange={() => {}}
                      changeRequestMap={{}}
                      onResetFilters={() => {}}
                    />
                  );
                return (
                  <MonthView
                    {...shared}
                    boardRows={board.rows}
                    memberUserIds={null}
                    date={date}
                    vacation={[]}
                    sickness={[]}
                    school={school}
                    onOpenDay={(opened) => {
                      window.calendarViewContract.opened.push(`Tag ${toLocalDateString(opened)}`);
                      if (phone) setDay(opened);
                    }}
                  />
                );
              }}
            </ViewHarness>
          </WithBoardAbsences>
        </CalendarColumn>
        {panel && (
          <ParkplatzPanel
            jobs={[contractJob('Ersatzteil'), parked]}
            loading={false}
            parkingContexts={parkingContexts}
            error={null}
            memberNames={{}}
            onClose={() => setPanel(false)}
            onEditContext={() => {}}
            onScheduleJob={() => {}}
            onDispatchJob={() => {}}
          />
        )}
      </div>
    </Providers>
  );
}

/** One employee's schedule. The test clock selects the date, the board supplies its status. */
function employeeBoard(date: string): CalendarBoardContext {
  const board = boardFor([date]);
  return {
    ...board,
    rows: board.rows.slice(0, 1),
    days: board.days.slice(0, 1).map((day) => {
      if (date === '2026-12-19')
        return { ...day, targetMinutes: 0, baseTargetMinutes: 0, reason: 'no_work_day' };
      if (date === '2026-12-26')
        return {
          ...day,
          targetMinutes: 0,
          reason: 'holiday',
          label: '2. Weihnachtstag',
          absence: { type: 'vacation', portion: 'full' },
        };
      if (date === '2026-12-25')
        return { ...day, targetMinutes: 0, reason: 'holiday', label: '1. Weihnachtstag' };
      return day;
    }),
  };
}

export function CalendarDayLoadingFixture(): React.JSX.Element {
  const [loading, setLoading] = useState(true);
  const innerRef = useRef<HTMLDivElement>(null);
  const dayScroller = useCallback(() => innerRef.current, []);
  const [office, setOffice] = useState(false);
  const phone = usePhoneQuery();
  const [now] = useState(Date.now);
  const today = formatBerlinLocalDate(new Date(now));
  const date = calendarAnchorDate(today);
  return (
    <Providers now={now}>
      <h1>Tagesansicht</h1>
      <button type="button" onClick={() => setOffice(true)}>
        Büro
      </button>
      <button type="button" onClick={() => setLoading(false)}>
        Einträge zeigen
      </button>
      <ViewHarness jobs={[]} board={employeeBoard(today)} needed={getCalendarFetchRange(date, 'day')}>
        {({ board, mutations, actions }) => (
          <main className="flex h-full flex-col">
            <CalendarPage embedded={false}>
              <CalendarColumn>
                <div ref={innerRef} className="flex-1 overflow-auto">
                  {loading ? (
                    <KalenderContentSkeleton view="day" isAdminOrManager={office} />
                  ) : (
                    <WithBoardAbsences board={board}>
                      <DayView
                        phone={phone}
                        date={date}
                        todayIso={today}
                        zoom={1}
                        onZoomChange={() => {}}
                        entries={[]}
                        jobs={[]}
                        members={members.slice(0, 1)}
                        board={board}
                        holidays={{ ...holidays, holidayRegion: 'NW' }}
                        organizationSettings={settings}
                        currentUserId="worker"
                        currentUserRole={office ? 'buero' : 'employee'}
                        changeRequestMap={{}}
                        mutations={mutations}
                        actions={{ ...actions, isManager: office }}
                        parkingContexts={new Map()}
                        onParkedContextMissing={() => {}}
                        onSessionClick={() => {}}
                        verticalScroller={dayScroller}
                        onResetFilters={() => {}}
                      />
                    </WithBoardAbsences>
                  )}
                </div>
              </CalendarColumn>
            </CalendarPage>
          </main>
        )}
      </ViewHarness>
    </Providers>
  );
}
