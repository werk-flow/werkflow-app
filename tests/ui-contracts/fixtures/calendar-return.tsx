import { Activity, useEffect, useReducer, useRef } from 'react';
import { CalendarContainer } from '@/components/kalender/calendar-container';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { usePageBodies } from '@/components/shared/page-body-keyboard-scroll';
import { BannerProvider } from '@/components/ui/banner';
import { EMPTY_CALENDAR_BOARD } from '@/lib/calendar/board';
import { DEFAULT_CALENDAR_PREFERENCES } from '@/lib/calendar/preferences';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import { contractJob } from '../calendar-service-boundaries';
import { mountFixture } from '../mount-fixture';

declare global {
  interface Window {
    openCalendarJob: (jobNumber: string) => void;
  }
}

const CALENDAR = '/kalender';

/** The areas in the router's order: the shown one first, so a second visit moves the calendar's elements. */
function visitArea(areas: string[], path: string): string[] {
  const area = path.startsWith(CALENDAR) ? CALENDAR : '/auftraege';
  return [area, ...areas.filter((other) => other !== area)];
}

function CalendarReturn({ role }: { role: 'admin' | 'employee' }) {
  const main = useRef<HTMLElement>(null);
  usePageBodies(main);
  const [areas, visit] = useReducer(visitArea, [CALENDAR]);
  useEffect(() => {
    const show = () => visit(window.location.pathname);
    window.openCalendarJob = (jobNumber) => {
      history.pushState(null, '', `/auftraege/${jobNumber}`);
      show();
    };
    window.addEventListener('popstate', show);
    return () => window.removeEventListener('popstate', show);
  }, []);
  const office = role === 'admin';
  return (
    <main ref={main} className="h-dvh overflow-hidden" data-field-worker={office ? undefined : ''}>
      {areas.map((area, index) => (
        <Activity key={area} mode={index === 0 ? 'visible' : 'hidden'}>
          <div className="flex h-full flex-col">
            {area === CALENDAR ? (
              <CalendarContainer
                organizationId="org-a"
                currentUserId="contract-caller"
                currentUserRole={role}
                isAdminOrManager={office}
                members={[]}
                organizationSettings={getDefaultTimeTrackingSettings('org-a')}
                initialPreferences={DEFAULT_CALENDAR_PREFERENCES}
                initialView="week"
              />
            ) : (
              <h1>Auftrag</h1>
            )}
          </div>
        </Activity>
      ))}
    </main>
  );
}

const role = location.hash === '#employee' ? 'employee' : 'admin';
window.calendarContract.plan = {
  jobs: [7, 8, 9, 10, 11].flatMap((day) =>
    ['früh', 'spät'].map((time) => ({
      ...contractJob(`Wartung ${day}. ${time}`),
      id: `${day}-${time}`,
      plannedDate: `2026-09-${String(day).padStart(2, '0')}`,
      plannedTime: time === 'früh' ? '08:00' : '14:00',
      assignedUserIds: ['contract-caller'],
      assignedEmployeeRecordIds: ['kim'],
    })),
  ),
  board: {
    ...EMPTY_CALENDAR_BOARD,
    rows: [
      {
        employeeRecordId: 'kim',
        userId: 'contract-caller',
        displayName: 'Kim Test',
        role,
        hasLogin: true,
        teamId: null,
        teamName: null,
        entryDate: null,
        exitDate: null,
        accessEndDate: null,
      },
    ],
  },
};
history.replaceState(null, '', CALENDAR);
mountFixture(
  <RealtimeProvider>
    <BannerProvider>
      <CalendarReturn role={role} />
    </BannerProvider>
  </RealtimeProvider>,
);
