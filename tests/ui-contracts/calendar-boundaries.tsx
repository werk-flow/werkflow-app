import { useCallback, useState } from 'react';
import { CalendarViewTabs } from '@/components/kalender/calendar-view-tabs';
import type { CalendarView } from '@/components/kalender/calendar-container';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { Input } from '@/components/ui/input';
import { SearchInput } from '@/components/ui/search-input';
import {
  useCalendarRangeData,
  type CalendarInitialData,
} from '@/components/kalender/use-calendar-range-data';
import { useParkedJobs, useParkingContexts } from '@/components/kalender/use-parking-data';
import { calendarActionResult } from '@/lib/calendar/action-result';
import { occurrenceSaveEcho } from '@/lib/planning/occurrence-save-echo';
import { useLiveView } from '@/hooks/use-live-view';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { getCalendarFetchRange } from '@/lib/calendar/navigation';
import { CalendarOrganizationContext, contractJob } from './calendar-service-boundaries';
const required = ['jobs', 'holidays'] as const;
const day = getCalendarFetchRange(new Date(2026, 8, 8, 12), 'day');
const week = getCalendarFetchRange(new Date(2026, 8, 8, 12), 'week');
const scopeAlwaysActive = (): boolean => true;
function CalendarReader({
  organization,
  initial,
}: {
  organization: string;
  initial?: CalendarInitialData;
}): React.JSX.Element {
  useRealtimeRouterRefresh({ tables: ['clients'] });
  const [needed, setNeeded] = useState(day);
  const [errors, setErrors] = useState(0);
  const [pendingRefresh, setPendingRefresh] = useState(false);
  const [secondCompletion, setSecondCompletion] = useState<(() => void) | null>(null);
  const [transportFailure, setTransportFailure] = useState(false);
  const [completion, setCompletion] = useState<(() => void) | null>(null);
  const reportReadFailure = useCallback(() => setErrors((count) => count + 1), []);
  const parking = useParkedJobs({
    isScopeActive: scopeAlwaysActive,
    isAdminOrManager: true,
    reportReadFailure,
  });
  const { parkingContexts, readParkingContexts } = useParkingContexts({
    isScopeActive: scopeAlwaysActive,
    isAdminOrManager: true,
    reportReadFailure,
    organizationId: organization,
  });
  // The calendar's live view of parking blockers (use-calendar-data.ts), on the real reader.
  useLiveView<null>({
    tables: ['work_blockers'],
    read: async ({ onlyEvents }) =>
      (await readParkingContexts(onlyEvents)) ? { ok: true, data: null } : { ok: false },
    initialData: null,
  });
  const view = useCalendarRangeData({
    organizationId: organization,
    identityKey: 'caller:admin',
    needed,
    initial,
    requiredDatasets: required,
    onReadFailed: reportReadFailure,
    readPlanningExtras: parking.readPlanningExtras,
  });
  return (
    <section aria-label="Kalendervertrag">
      <output aria-label="Daten">{view.jobs.map((job) => job.title).join(',')}</output>
      <output aria-label="Geparkt">{parking.parkedJobs.map((job) => job.title).join(',')}</output>
      <output aria-label="Parkplatz">
        {[...(parkingContexts?.values() ?? [])].map((context) => context.note).join(',')}
      </output>
      <output aria-label="Betriebsruhe">{view.holidays.closureDays.map((day) => day.label).join(',')}</output>
      <output aria-label="Zustand">{view.readiness.kind}</output>
      <output aria-label="Mutationen">{view.isMutating ? 'aktiv' : 'frei'}</output>
      <output aria-label="Transportfehler">{transportFailure ? 'fehlgeschlagen' : 'keiner'}</output>
      <output aria-label="Fehler">{errors}</output>
      <button onClick={() => setNeeded(week)}>Woche</button>
      <button onClick={() => setNeeded(day)}>Tag</button>
      <button onClick={() => setNeeded(getCalendarFetchRange(new Date(2026, 8, 22, 12), 'day'))}>
        Anderer Tag
      </button>
      <button
        disabled={pendingRefresh}
        onClick={async () => {
          setPendingRefresh(true);
          await view.refreshAll();
          setPendingRefresh(false);
        }}
      >
        Aktualisieren
      </button>
      <button
        onClick={() => {
          const release = view.beginMutation();
          view.updateJobs(() => [contractJob('optimistisch')]);
          setCompletion(() => release);
        }}
      >
        Speichern starten
      </button>
      <button onClick={() => completion?.()}>Speichern beenden</button>
      <button
        onClick={() => {
          // A visit move that succeeded: its occurrence row came back at version 2.
          view.coverSaveEcho(
            occurrenceSaveEcho({
              occurrenceId: 'occ-1',
              version: 2,
              jobId: 'job-1',
              replacedAssignmentIds: ['22222222-2222-4222-8222-222222222222'],
            }),
          );
          completion?.();
        }}
      >
        Verschieben bestätigen
      </button>
      <button
        onClick={() => {
          const release = view.beginMutation();
          setSecondCompletion(() => release);
        }}
      >
        Zweites Speichern starten
      </button>
      <button onClick={() => secondCompletion?.()}>Zweites Speichern beenden</button>
      <button
        onClick={async () => {
          const release = view.beginMutation();
          try {
            const result = await calendarActionResult(async () => {
              throw new Error('held transport failure');
            });
            setTransportFailure(!result.success);
          } finally {
            release();
          }
        }}
      >
        Transportfehler auslösen
      </button>
    </section>
  );
}
export function CalendarContractFixture(): React.JSX.Element {
  const [partialSeed, setPartialSeed] = useState(false);
  const [organization, setOrganization] = useState('org-a');
  const [search, setSearch] = useState('');
  const [activeView, setActiveView] = useState<CalendarView>('month');
  const [showJobs, setShowJobs] = useState(true);
  const [showWorkingHours, setShowWorkingHours] = useState(false);
  return (
    <CalendarOrganizationContext.Provider value={organization}>
      <button onClick={() => setOrganization((old) => (old === 'org-a' ? 'org-b' : 'org-a'))}>
        Organisation wechseln
      </button>
      <output aria-label="Organisation">{organization}</output>
      <button onClick={() => setPartialSeed(true)}>Teilweise geladene Woche</button>
      {/* Typing here holds the live calendar's event reads (lib/ui/interaction-hold.ts). */}
      <Input aria-label="Notiz" />
      {/* Typing here holds nothing: the list it filters stays live. */}
      <SearchInput aria-label="Liste durchsuchen" value={search} onValueChange={setSearch} />
      <CalendarViewTabs
        view={activeView}
        onViewChange={setActiveView}
        members={[]}
        selectedMemberIds={null}
        onSelectedMemberIdsChange={() => {}}
        isAdminOrManager={false}
        showWorkingHours={showWorkingHours}
        onShowWorkingHoursChange={setShowWorkingHours}
        showJobs={showJobs}
        onShowJobsChange={setShowJobs}
      />
      <RealtimeProvider>
        <CalendarReader
          key={String(partialSeed)}
          organization={organization}
          {...(partialSeed ? { initial: { range: week, entries: [] } } : {})}
        />
      </RealtimeProvider>
    </CalendarOrganizationContext.Provider>
  );
}
