'use client';

import { useState } from 'react';
import type { useBanner } from '@/components/ui/banner';
import type { CalendarJob } from '@/lib/jobs/types';
import { lazyParkingContextDialog } from './parking-context-dialog-lazy';
import type { CalendarData } from './use-calendar-data';
import type { ParkFlowState } from './use-park-flow';

/** The Parkplatz context of `job`; it settles the park flow a drag or a card command started. */
export function ParkingContextOverlay({
  job,
  parkFlow,
  data,
  showBanner,
}: {
  job: CalendarJob;
  parkFlow: ParkFlowState;
  data: Pick<CalendarData, 'parkingContexts' | 'handleOperationStart' | 'fetchParkingContexts'>;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
}): React.JSX.Element {
  const { parkFlowRef, setParkingContextJob } = parkFlow;
  // A refusal rolls the card back, but the open draft still represents a new park.
  const [isNewPark] = useState(parkFlow.hasPendingPark);
  return (
    <lazyParkingContextDialog.Dialog
      open
      jobId={job.jobId ?? job.id}
      jobTitle={job.title}
      expectedExecutionVersion={job.executionVersion ?? 0}
      isAlreadyParked={!isNewPark}
      existingContext={isNewPark ? null : (data.parkingContexts?.get(job.jobId ?? job.id) ?? null)}
      onOpenChange={(open) => {
        if (open) return;
        parkFlowRef.current?.cancelled();
        parkFlowRef.current = null;
        setParkingContextJob(null);
      }}
      onSaveStart={() => {
        if (!isNewPark) return data.handleOperationStart();
        if (!parkFlowRef.current) parkFlow.handlePark(job);
        if (!parkFlowRef.current) return false;
      }}
      onSaveFailed={() => {
        parkFlowRef.current?.failed();
        parkFlowRef.current = null;
      }}
      onSaved={async () => {
        const flow = parkFlowRef.current;
        parkFlowRef.current = null;
        // The contexts map is current before the dialog closes: a Parkplatz card dragged right after the
        // save reads it at the pointer, and a stale map would refuse the drop as „ohne Kontext“.
        await data.fetchParkingContexts();
        setParkingContextJob(null);
        if (flow) {
          flow.saved(() => parkFlow.undoPark(job));
          return;
        }
        showBanner({ variant: 'success', message: 'Parkplatz-Kontext wurde gespeichert.' });
      }}
    />
  );
}
