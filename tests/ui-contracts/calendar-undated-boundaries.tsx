import { role } from './calendar-undated-service-boundaries';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { OfficeStartLayout } from '@/components/dashboard/office-start-layout';
import { CalendarReadError } from '@/components/kalender/calendar-read-error';
import { CalendarContainer } from '@/components/kalender/calendar-container';
import { EmbeddedCalendarContext } from '@/components/kalender/embedded-calendar-context';
import { KalenderPageSkeleton } from '@/components/loading-states/kalender-page-skeleton';
import { OfficeStartPageSkeleton } from '@/components/loading-states/office-start-page-skeleton';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { PageShell } from '@/components/shared/page-shell';
import { BannerProvider } from '@/components/ui/banner';
import { DEFAULT_CALENDAR_PREFERENCES } from '@/lib/calendar/preferences';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';

const embedded = location.search.includes('start');
const loading = embedded ? <OfficeStartPageSkeleton /> : <KalenderPageSkeleton />;
const server = location.search.includes('server');
// Hold the actual route HTML until the spec supplies the client result.
if (server) document.body.innerHTML = renderToString(loading);
const root = createRoot(document.body);

function week(total: number | null) {
  const office = role !== 'employee';
  return (
    <CalendarContainer
      organizationId="org-a"
      currentUserId="contract-caller"
      currentUserRole={role}
      isAdminOrManager={office}
      members={[{ user_id: 'contract-caller', first_name: 'Alex', last_name: 'Test', email: '', role }]}
      undatedJobs={
        !office
          ? undefined
          : total === null
            ? null
            : {
                total,
                jobs: Array.from({ length: total }, (_, index) => ({
                  id: String(index),
                  title: `Wärmepumpe installieren und Leitungen prüfen ${index + 1}`,
                  customer: 'Testbau',
                  location: 'Kassel',
                })),
              }
      }
      organizationSettings={getDefaultTimeTrackingSettings('org-a')}
      initialPreferences={{ ...DEFAULT_CALENDAR_PREFERENCES, hideWeekends: true }}
      initialView="week"
    />
  );
}

function renderQueue(total: number | null | 'loading' | 'settings') {
  if (total === 'loading') return root.render(loading);
  const calendar =
    total === 'settings' ? <CalendarReadError kind="preferences_failed" embedded={embedded} /> : week(total);
  root.render(
    <RealtimeProvider>
      <BannerProvider>
        {embedded ? (
          <PageShell>
            <OfficeStartLayout
              calendar={<EmbeddedCalendarContext value>{calendar}</EmbeddedCalendarContext>}
              tasks="Offene Aufgaben"
            />
          </PageShell>
        ) : (
          calendar
        )}
      </BannerProvider>
    </RealtimeProvider>,
  );
}

declare global {
  interface Window {
    renderQueue: typeof renderQueue;
  }
}
window.renderQueue = renderQueue;
if (!server) renderQueue('loading');
