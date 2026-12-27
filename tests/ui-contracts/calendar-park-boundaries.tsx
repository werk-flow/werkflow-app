// Parking from the calendar with the real flow, card popover, drag engine and context dialog, whose
// download the spec holds or fails (manual-entry-button-boundaries.ts).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDragProvider,
  useCalendarDrag,
  useDragSurface,
  type DragSurface,
} from '@/components/kalender/drag-engine/drag-engine';
import { JobEventPopover, type OpenCard } from '@/components/kalender/job-event-popover';
import { useCalendarMutations } from '@/components/kalender/mutations/use-calendar-mutations';
import { CalendarLiveRegion } from '@/components/kalender/surface/live-region';
import { CalendarClockContext } from '@/components/kalender/surface/use-now-tick';
import { ParkingContextOverlay } from '@/components/kalender/parking-context-overlay';
import { useParkFlow } from '@/components/kalender/use-park-flow';
import { BannerProvider, useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import type { CalendarJob } from '@/lib/jobs/types';
import type { JobParkingContext } from '@/lib/parking/types';
import { contractJob } from './calendar-service-boundaries';

declare global {
  interface Window {
    /** Parks begun, and how often one gave its hold on the calendar back. */
    uiContractParking: { begun: number; settled: number };
    uiContractRefuseParkRetry?: boolean;
    /** Answers the context read after a save, which waits for the spec. */
    uiContractAnswerContexts?: () => void;
  }
}

const VISIT: CalendarJob = {
  ...contractJob('Heizungswartung'),
  id: 'visit-1',
  occurrenceId: 'visit-1',
  jobId: 'job-1',
  plannedTime: '09:00',
  entryKind: 'job_visit',
};
const NO_CONTEXTS: Map<string, JobParkingContext> = new Map();
const readNothing = async (): Promise<boolean> => true;
const readContextsWhenAnswered = (): Promise<boolean> =>
  new Promise((resolve) => {
    window.uiContractAnswerContexts = () => resolve(true);
  });

function ParkingDropZone(): React.JSX.Element {
  const { registerDropZone } = useCalendarDrag();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(
    () => (ref.current ? registerDropZone({ zone: 'parkplatz', element: ref.current }) : undefined),
    [registerDropZone],
  );
  return (
    <div ref={ref} role="group" aria-label="Parkplatz" style={{ width: 300, height: 200, marginTop: 200 }} />
  );
}

function ParkingCalendar(): React.JSX.Element {
  const { showBanner } = useBanner();
  const { startDrag } = useCalendarDrag();
  const [jobs, setJobs] = useState([VISIT]);
  const [parked, setParked] = useState<CalendarJob[]>([]);
  const [card, setCard] = useState<OpenCard | null>(null);
  const jobsRef = useRef(jobs);
  useLayoutEffect(() => {
    jobsRef.current = jobs;
  });
  const beginMutation = useCallback(() => {
    window.uiContractParking.begun += 1;
    return () => {
      window.uiContractParking.settled += 1;
    };
  }, []);
  const mutations = useCalendarMutations({
    beginMutation,
    coverSaveEcho: () => {},
    updateJobs: setJobs,
    updateParkedJobs: setParked,
    jobsRef,
    showBanner,
    isScopeActive: () => true,
    requestApproval: async () => null,
    requestPlanningApproval: async () => null,
    silentRefresh: () => {},
  });
  const parkFlow = useParkFlow({
    mutations,
    showBanner,
    parkingContextsRef: useRef(NO_CONTEXTS),
    fetchParkingContexts: readNothing,
    fetchParkedJobs: readNothing,
  });
  const { handlePark, parkingContextJob } = parkFlow;
  const surface = useMemo<DragSurface>(
    () => ({
      resolveTarget: () => null,
      checkTarget: () => ({ ok: true }),
      onDrop: () => handlePark(VISIT),
      scrollContainer: () => null,
    }),
    [handlePark],
  );
  useDragSurface(surface);
  return (
    <main>
      <h1>Komponentenverträge</h1>
      {jobs.map((job) => (
        <Button
          key={job.id}
          onPointerDown={(event) =>
            startDrag(event, {
              payload: {
                kind: 'occurrence',
                job,
                sourceEmployeeRecordId: null,
                sourceUserId: null,
                sourceDate: '2026-09-08',
              },
              ghost: { label: job.title, width: 200, height: 40 },
              pointerOffset: { x: 10, y: 10 },
            })
          }
          onClick={(event) => setCard({ job, anchor: event.currentTarget, row: null })}
        >
          {job.title}
        </Button>
      ))}
      <output aria-label="Geparkt">{parked.length}</output>
      <ParkingDropZone />
      <JobEventPopover
        card={card}
        onClose={() => setCard(null)}
        memberNames={{}}
        canEditPlanning
        rows={[]}
        mutations={mutations}
        onPark={handlePark}
      />
      {parkingContextJob && (
        <ParkingContextOverlay
          job={parkingContextJob}
          parkFlow={{
            ...parkFlow,
            handlePark: (job) => handlePark(window.uiContractRefuseParkRetry ? { ...job, jobId: null } : job),
          }}
          data={{
            parkingContexts: NO_CONTEXTS,
            handleOperationStart: beginMutation,
            fetchParkingContexts: readContextsWhenAnswered,
          }}
          showBanner={showBanner}
        />
      )}
    </main>
  );
}

export function CalendarParkContractFixture(): React.JSX.Element {
  return (
    <CalendarClockContext.Provider value={Date.parse('2026-09-08T06:00:00.000Z')}>
      <BannerProvider>
        <CalendarLiveRegion>
          <CalendarDragProvider>
            <ParkingCalendar />
          </CalendarDragProvider>
        </CalendarLiveRegion>
      </BannerProvider>
    </CalendarClockContext.Provider>
  );
}
