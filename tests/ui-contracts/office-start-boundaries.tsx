import { ChartColumn } from 'lucide-react';
import { useEffect, useState } from 'react';
import { OfficeStartLayout } from '@/components/dashboard/office-start-layout';
import { useWeeklyFigures } from '@/components/dashboard/use-weekly-figures';
import { WeeklyFigures } from '@/components/dashboard/weekly-figures';
import { CalendarContainer } from '@/components/kalender/calendar-container';
import { EmbeddedCalendarContext } from '@/components/kalender/embedded-calendar-context';
import { ListPanesPage } from '@/components/shared/list-panes';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { BannerProvider } from '@/components/ui/banner';
import { KindIcon } from '@/components/ui/kind-icon';
import { DEFAULT_CALENDAR_PREFERENCES } from '@/lib/calendar/preferences';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import { OfficeStartView, type OfficeStartRead } from '@/components/dashboard/office-start-sections';
import { KalenderPageSkeleton } from '@/components/loading-states/kalender-page-skeleton';
import { OfficeStartPanesSkeleton } from '@/components/loading-states/office-start-page-skeleton';
import type { AttentionTask } from '@/lib/attention/types';
import { answerReads } from './background-read-boundaries';

function calendarCase() {
  const [view, , filterRole, figures] = location.hash.slice(1).split(':');
  const role = filterRole === 'admin' || filterRole === 'employee' ? filterRole : 'buero';
  return { view, role, saved: Boolean(filterRole), figures } as const;
}

export function useOrganization() {
  return { activeOrg: { orgId: 'org-1', role: calendarCase().role } };
}

/**
 * Five jobs past their last visit and four Wartungen due, two of them
 * overdue, behind a time approval and a vacation request the start page
 * leaves out.
 */
const TASKS: AttentionTask[] = [
  {
    sourceType: 'time_session_approval',
    sourceId: 'session-1',
    personName: 'Max Mustermann',
    date: '2026-11-16',
    jobTitle: null,
    openSinceDays: 1,
  },
  {
    sourceType: 'vacation_request_approval',
    sourceId: 'vacation-1',
    personName: 'Max Mustermann',
    startDate: '2026-12-21',
    endDate: '2026-12-23',
    dayPortion: 'full',
    totalDays: 3,
    openSinceDays: 2,
  },
  ...[1, 2, 3, 4, 5].map(
    (day): AttentionTask => ({
      sourceType: 'job_past_last_visit',
      sourceId: `00000000-0000-4000-8000-00000000000${day}`,
      jobLabel: `A-2026-00${day} · Heizung warten`,
      jobHref: `/auftraege/A-2026-00${day}`,
      lastVisitDate: `2026-11-0${day}`,
    }),
  ),
  ...(
    [
      ['2026-11-02', true, 'Heizzentrale Lindenhof'],
      ['2026-11-12', true, null],
      ['2026-11-30', false, 'Heizzentrale Lindenhof'],
      ['2026-12-04', false, 'Heizzentrale Lindenhof'],
    ] as const
  ).map(
    ([dueDate, overdue, siteName], index): AttentionTask => ({
      sourceType: 'maintenance_due',
      sourceId: `00000000-0000-4000-8000-00000000010${index}`,
      equipmentLabel: index === 0 ? 'Gasbrennwertkessel, Speicher' : 'Enthärtungsanlage',
      siteName,
      dueDate,
      overdue,
      href: `/service/wartung?q=WPL-2026-000${index}`,
    }),
  ),
];

const replace = () => Promise.resolve();

/** A read in the state the live view reports: current, stale with its last data, still loading, or failed without data. */
function read<T>(state: 'current' | 'stale' | 'loading' | 'failed', data: T): OfficeStartRead<T> {
  if (state === 'loading') return { data: undefined, isLoading: true, isStale: false, replace };
  if (state === 'failed') return { data: undefined, isLoading: false, isStale: true, replace };
  return { data, isLoading: false, isStale: state === 'stale', replace };
}

/** Phone work the server refused: open in Aufgaben, and personnel data the start page never names. */
const REFUSED_PHONE_WORK: AttentionTask = {
  sourceType: 'field_sync_refusal',
  sourceId: 'refusal-1',
  personName: 'Max Mustermann',
  workName: 'Stempelzeit',
  reason: 'Der Monat ist bereits abgeschlossen. Ein Admin muss ihn zuerst wieder öffnen.',
  capturedAt: '2026-11-16T06:00:00Z',
  jobNumber: null,
  jobTitle: null,
  links: [],
};

const CASES = [
  ['filled', read('current', { tasks: TASKS })],
  ['empty', read('current', { tasks: [] })],
  ['personnel-only', read('current', { tasks: [REFUSED_PHONE_WORK] })],
  ['personnel-only-stale', read('stale', { tasks: [REFUSED_PHONE_WORK] })],
  ['attention-failed', read('failed', { tasks: [] })],
  ['attention-loading', read('loading', { tasks: [] })],
  ['attention-stale', read('stale', { tasks: TASKS })],
  ['attention-stale-empty', read('stale', { tasks: [] })],
] as const;

/** The person's membership as the page knows it, which can be older than the server's. */
type Membership = { orgId: string; role: 'admin' | 'buero' | 'employee' };
/** Six overdue callbacks at first, one more after each read. `failure` is the error every read gets while it is set. */
const weekly: {
  reads: number;
  organizations: unknown[];
  failure: string | null;
  setMembership?: (membership: Membership) => void;
  /** Aufgaben read again: they now list only Admin's own overdue callback, due at this time. */
  listOverdueCallback?: (callbackDueAt: string) => void;
} = { reads: 0, organizations: [], failure: location.hash.endsWith(':failed') ? 'load_failed' : null };
declare global {
  interface Window {
    weeklyFiguresContract: typeof weekly;
  }
}
window.weeklyFiguresContract = weekly;
answerReads({
  'weekly-outcome-numbers': (input) => {
    weekly.reads += 1;
    weekly.organizations.push(input);
    if (weekly.failure) return Promise.resolve({ success: false, error: weekly.failure });
    return Promise.resolve({
      success: true,
      weeks: [
        {
          weekStart: '2026-12-28',
          lastDay: '2026-12-31',
          overdue: {
            followUps: 0,
            requestCallbacks: 5 + weekly.reads,
            maintenance: 0,
            staleRequests: 0,
            waitingHandovers: 0,
            blockerReviews: 0,
          },
          handover: { released: 8, medianWorkdays: 1.5, withinTwoWorkdays: 5 },
          workReports: { finished: 3, withReport: 2 },
          timeCapture: { entries: 11, byEmployee: 9 },
        },
      ],
    });
  },
});

/** One follow-up falls due half an hour after the page opens; the other was due the day before. */
const FOLLOW_UPS = ['2026-09-08T10:30:00Z', '2026-09-07T10:30:00Z'].map(
  (dueAt, index): AttentionTask => ({
    sourceType: 'client_follow_up',
    sourceId: `follow-up-${index}`,
    clientId: 'client-1',
    clientName: 'Hausverwaltung Lindenhof',
    title: 'Angebot nachfassen',
    dueAt,
    ownerName: 'Erika Musterfrau',
    ownerUnavailable: false,
  }),
);

/** Admin's figures with their own live read, beside the calendar's. */
function Figures() {
  const [membership, setMembership] = useState<Membership>({ orgId: 'org-a', role: 'admin' });
  const [tasks, setTasks] = useState(FOLLOW_UPS);
  useEffect(() => {
    weekly.setMembership = setMembership;
    weekly.listOverdueCallback = (callbackDueAt) =>
      setTasks([
        {
          sourceType: 'client_request_callback_overdue',
          sourceId: 'request-1',
          requestNumber: null,
          summary: 'Heizung bleibt kalt',
          urgency: 'normal',
          callbackDueAt,
          ownerName: 'Erika Musterfrau',
          ownerUnavailable: false,
          assignedToMe: true,
        },
      ]);
  }, []);
  const week = useWeeklyFigures(membership, tasks);
  return week && <WeeklyFigures read={week} icon={<KindIcon action={ChartColumn} />} />;
}

/** The page column beside the 256 px sidebar at 768 px, where the placeholder is measured. */
const COLUMN_AT_768 = { width: 512, height: 900, display: 'flex', flexDirection: 'column' } as const;

export function OfficeStartContractFixture() {
  const { view, role, saved, figures } = calendarCase();
  const office = role !== 'employee';
  if (view === 'calendar' || view === 'week' || view === 'day' || view === 'month') {
    const calendar = (
      <CalendarContainer
        organizationId="org-a"
        currentUserId="contract-caller"
        currentUserRole={role}
        isAdminOrManager={office}
        members={
          saved && office
            ? [{ user_id: 'contract-caller', first_name: 'Alex', last_name: 'Test', email: '', role }]
            : []
        }
        organizationSettings={getDefaultTimeTrackingSettings('org-a')}
        initialPreferences={{
          ...DEFAULT_CALENDAR_PREFERENCES,
          hideWeekends: saved && office,
          showJobs: office,
        }}
        initialView={view === 'calendar' ? 'week' : view}
      />
    );
    return (
      <>
        {saved && (
          <div className="h-dvh" data-testid="calendar-loading">
            {view === 'calendar' ? (
              <ListPanesPage title="Start">
                <OfficeStartPanesSkeleton />
              </ListPanesPage>
            ) : (
              <KalenderPageSkeleton />
            )}
          </div>
        )}
        <main className="flex h-dvh flex-col" data-field-worker={office ? undefined : ''}>
          <RealtimeProvider>
            <BannerProvider>
              {view !== 'calendar' ? (
                calendar
              ) : (
                <ListPanesPage title="Start">
                  <OfficeStartLayout
                    figures={figures && <Figures />}
                    calendar={<EmbeddedCalendarContext value>{calendar}</EmbeddedCalendarContext>}
                    tasks={
                      <>
                        Offene Aufgaben
                        {figures && <OfficeStartView attention={read('current', { tasks: TASKS })} />}
                      </>
                    }
                  />
                </ListPanesPage>
              )}
            </BannerProvider>
          </RealtimeProvider>
        </main>
      </>
    );
  }
  return (
    <>
      {CASES.map(([name, attention]) => (
        // The pane's own inset, which the rows' hover hangs into.
        <div key={name} className="p-4" data-testid={`office-start-${name}`}>
          <OfficeStartView attention={attention} />
        </div>
      ))}
      {/* What the office sees first: the server's placeholder until the calendar's code arrives. */}
      <main data-testid="office-start-placeholder" style={COLUMN_AT_768}>
        <ListPanesPage title="Start">
          <OfficeStartPanesSkeleton />
        </ListPanesPage>
      </main>
    </>
  );
}
