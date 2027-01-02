import { role } from './calendar-undated-service-boundaries';
import { contractJob } from './calendar-service-boundaries';
import { EMPTY_CALENDAR_BOARD } from '@/lib/calendar/board';
import { getBerlinWeekFetchRange } from '@/lib/calendar/business-range';
import { EMPTY_HOLIDAY_CALENDAR } from '@/lib/personnel/targets';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { OfficeStartLayout } from '@/components/dashboard/office-start-layout';
import { CalendarReadError } from '@/components/kalender/calendar-read-error';
import { CalendarContainer } from '@/components/kalender/calendar-container';
import { EmbeddedCalendarContext } from '@/components/kalender/embedded-calendar-context';
import { KalenderPageSkeleton } from '@/components/loading-states/kalender-page-skeleton';
import { OfficeStartPanesSkeleton } from '@/components/loading-states/office-start-page-skeleton';
import { ListPanesPage } from '@/components/shared/list-panes';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { BannerProvider } from '@/components/ui/banner';
import { readCalendarPreferences } from '@/lib/calendar/preferences';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';

const embedded = location.search.includes('start');
const loading = embedded ? (
  <ListPanesPage title="Start">
    <OfficeStartPanesSkeleton />
  </ListPanesPage>
) : (
  <KalenderPageSkeleton />
);
const server = location.search.includes('server');
// Hold the actual route HTML until the spec supplies the client result.
if (server) document.body.innerHTML = renderToString(loading);
const filtered = location.search.includes('filtered');
const hasWeek = filtered || location.search.includes('populated');
const root = hasWeek ? null : createRoot(document.body);
const query = new URLSearchParams(location.search);
const initialDate = query.get('date') ?? '2026-09-08';
const busy = location.search.includes('busy');
const overflow = query.get('overflow');
const shared = query.has('shared');
const personal = role === 'employee';
const overlap = location.search.includes('overlap');
// A week outside the person's employment has no row for them.
const people = location.search.includes('outside')
  ? 0
  : overflow === 'large'
    ? 16
    : overflow === 'mixed'
      ? 13
      : busy || overflow || personal || overlap
        ? 1
        : 0;
const monday = busy
  ? ['Wartung', 'Prüfung', 'Einbau']
  : Array.from(
      { length: overflow === 'stack' || overflow === 'mixed' ? Number(query.get('visits') ?? 14) : 0 },
      (_, i) => 'Wartung ' + i,
    );
const prefetched = {
  initialDate,
  holidayCalendar: {
    ...EMPTY_HOLIDAY_CALENDAR,
    closureDays: location.search.includes('closure')
      ? [{ closureDate: initialDate, label: 'Betriebsversammlung und gemeinsame Inventur' }]
      : [],
  },
  initialData: {
    range: getBerlinWeekFetchRange(initialDate, 1),
    entries: [],
    jobs: [
      ...monday.map((title, index) => ({
        ...contractJob(title),
        plannedDate: '2026-09-07',
        assignedUserIds: personal ? ['contract-caller'] : [],
        assignedEmployeeRecordIds: [overflow === 'mixed' && index >= 12 ? 'r9' : 'r1'],
      })),
      // Two visits of one person at the same time are a conflict.
      ...(overlap ? ['Wartung', 'Prüfung'] : []).map((title) => ({
        ...contractJob(title),
        plannedDate: initialDate,
        startAt: initialDate + 'T07:00:00Z',
        endAt: initialDate + 'T09:00:00Z',
        assignedEmployeeRecordIds: ['r1'],
      })),
      {
        ...contractJob('Rohrprüfung'),
        plannedDate: initialDate,
        ...(shared && { assignedUserIds: ['contract-caller'], assignedEmployeeRecordIds: ['r1', 'r2'] }),
        ...(personal && {
          assignedUserIds: ['contract-caller'],
          // Without a row the visit names only the account.
          ...(!people && { plannedTime: '08:30' }),
        }),
        ...(people > 0 && (personal || overlap) && { assignedEmployeeRecordIds: ['r1'] }),
      },
    ],
    vacation: [],
    sickness: [],
    board: {
      ...EMPTY_CALENDAR_BOARD,
      rows: Array.from({ length: people }, (_, i) => ({
        employeeRecordId: 'r' + (i + 1),
        displayName: overflow ? 'Alex Test ' + String(i + 1).padStart(2, '0') : 'Alex Test',
        userId: personal || (shared && i === 0) ? 'contract-caller' : null,
        role: null,
        hasLogin: personal || (shared && i === 0),
        teamId: null,
        teamName: null,
        entryDate: null,
        exitDate: null,
        accessEndDate: null,
      })),
    },
  },
};

function week() {
  const office = role !== 'employee';
  return (
    <CalendarContainer
      organizationId="org-a"
      currentUserId="contract-caller"
      currentUserRole={role}
      isAdminOrManager={office}
      members={[
        {
          user_id: 'contract-caller',
          first_name: 'Alex',
          last_name: 'Test',
          email: shared ? 'alex@example.org' : '',
          role,
        },
      ]}
      organizationSettings={getDefaultTimeTrackingSettings('org-a')}
      initialPreferences={readCalendarPreferences({
        calendar: {
          hideWeekends: true,
          onlyConflicts: filtered,
          search: location.search.includes('nomatch') ? 'Heizung' : '',
        },
      })}
      {...(hasWeek ? prefetched : {})}
      initialView={location.search.includes('today') ? 'day' : 'week'}
    />
  );
}

/** Opens the calendar over this server queue. An open calendar reads it again. */
let open = false;
function renderQueue(total: number | null | 'loading' | 'settings') {
  const wasOpen = open;
  open = total !== 'loading' && total !== 'settings';
  if (total === 'loading') return root?.render(loading);
  if (total !== 'settings') window.undatedOnServer = total;
  if (wasOpen && open) return void window.calendarContract.readQueues?.();
  const calendar =
    total === 'settings' ? <CalendarReadError kind="preferences_failed" embedded={embedded} /> : week();
  const tree = (
    <RealtimeProvider>
      <BannerProvider>
        {embedded ? (
          <ListPanesPage title="Start">
            <OfficeStartLayout
              calendar={<EmbeddedCalendarContext value>{calendar}</EmbeddedCalendarContext>}
              tasks="Offene Aufgaben"
            />
          </ListPanesPage>
        ) : (
          calendar
        )}
      </BannerProvider>
    </RealtimeProvider>
  );
  if (root) return root.render(tree);
  document.body.innerHTML = renderToString(tree);
  window.hydrateWeek = () => {
    hydrateRoot(document.body, tree);
  };
}

declare global {
  interface Window {
    renderQueue: typeof renderQueue;
    hydrateWeek: () => void;
  }
}
window.renderQueue = renderQueue;
if (hasWeek) renderQueue(6);
else if (!server) renderQueue('loading');
