import { OfficeStartLayout } from '@/components/dashboard/office-start-layout';
import { CalendarContainer } from '@/components/kalender/calendar-container';
import { EmbeddedCalendarContext } from '@/components/kalender/embedded-calendar-context';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { BannerProvider } from '@/components/ui/banner';
import { DEFAULT_CALENDAR_PREFERENCES } from '@/lib/calendar/preferences';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import { OfficeStartView, type OfficeStartRead } from '@/components/dashboard/office-start-sections';
import { KalenderPageSkeleton } from '@/components/loading-states/kalender-page-skeleton';
import { OfficeStartPageSkeleton } from '@/components/loading-states/office-start-page-skeleton';
import type { AttentionTask } from '@/lib/attention/types';

function calendarCase() {
  const [view, preview, filterRole] = location.hash.slice(1).split(':');
  const role = filterRole === 'admin' || filterRole === 'employee' ? filterRole : 'buero';
  return { view, preview, role, saved: Boolean(filterRole) } as const;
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
  ['attention-failed', read('failed', { tasks: [] })],
  ['attention-loading', read('loading', { tasks: [] })],
  ['attention-stale', read('stale', { tasks: TASKS })],
  ['attention-stale-empty', read('stale', { tasks: [] })],
] as const;

/** The page column beside the 256 px sidebar at 768 px, where the placeholder is measured. */
const COLUMN_AT_768 = { width: 512, height: 900, display: 'flex', flexDirection: 'column' } as const;

export function OfficeStartContractFixture() {
  const { view, preview, role, saved } = calendarCase();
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
        undatedJobs={
          preview === 'undated'
            ? {
                total: 9,
                jobs: Array.from({ length: 6 }, (_, index) => ({
                  id: `80000000-0000-4000-8000-00000000000${index}`,
                  title: `Bad sanieren ${index + 1}`,
                  customer: 'Testbau',
                  location: 'Kassel',
                })),
              }
            : undefined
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
            {view === 'calendar' ? <OfficeStartPageSkeleton /> : <KalenderPageSkeleton />}
          </div>
        )}
        <main className="flex h-dvh flex-col" data-field-worker={office ? undefined : ''}>
          <RealtimeProvider>
            <BannerProvider>
              {view !== 'calendar' ? (
                calendar
              ) : (
                <OfficeStartLayout
                  calendar={<EmbeddedCalendarContext value>{calendar}</EmbeddedCalendarContext>}
                  tasks="Offene Aufgaben"
                />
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
        <div key={name} data-testid={`office-start-${name}`}>
          <OfficeStartView attention={attention} />
        </div>
      ))}
      {/* What the office sees first: the server's placeholder until the calendar's code arrives. */}
      <main data-testid="office-start-placeholder" style={COLUMN_AT_768}>
        <OfficeStartPageSkeleton />
      </main>
    </>
  );
}
