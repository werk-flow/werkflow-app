'use client';

import { useState, type ReactElement } from 'react';

import { FieldWorkPackSource } from '@/components/auftraege/work-pack/field-work-pack-source';
import {
  dispatchBlocksLifecycle,
  JobDispatchSection,
} from '@/components/auftraege/job-detail/job-dispatch-section';
import { WorkLifecycleCard } from '@/components/auftraege/lifecycle/work-lifecycle-card';
import type { JobDispatchDetails } from '@/components/auftraege/job-detail/job-dispatch-details';
import type { WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';

export function FieldWorkPackExecutionSection({
  jobId,
  jobTitle,
  initialDispatchCards,
  initialDispatchError,
  lifecycleSnapshot,
  readOnly,
}: {
  jobId: string;
  jobTitle: string;
  initialDispatchCards?: JobDispatchDetails[] | undefined;
  initialDispatchError: string | null;
  lifecycleSnapshot: WorkLifecycleSnapshot | null;
  readOnly: boolean;
}): ReactElement {
  const initiallyBlocked = () =>
    dispatchBlocksLifecycle(initialDispatchCards, initialDispatchError ? 'error' : 'loading');
  const [blockLifecycleActions, setBlocked] = useState(initiallyBlocked);

  // Adopted during render, never in an effect (realtime-and-caching checklist).
  const [adoptedProps, setAdoptedProps] = useState({ initialDispatchCards, initialDispatchError });
  if (
    initialDispatchCards !== adoptedProps.initialDispatchCards ||
    initialDispatchError !== adoptedProps.initialDispatchError
  ) {
    setAdoptedProps({ initialDispatchCards, initialDispatchError });
    setBlocked(initiallyBlocked());
  }

  const dispatch = (
    <JobDispatchSection
      key={jobId}
      jobId={jobId}
      initialCards={initialDispatchCards}
      initialError={initialDispatchError}
      readOnly={readOnly}
      onBlockedChange={setBlocked}
    />
  );
  const lifecycle = (
    <FieldWorkPackSource
      sourceId={`${jobId}:lifecycle`}
      success={lifecycleSnapshot !== null}
      title="Arbeitsstand nicht verfügbar"
      description="Der Arbeitsstand und die Einsatzbereitschaft konnten nicht geladen werden. Es wird nichts als erfüllt angenommen."
    >
      {lifecycleSnapshot ? (
        <WorkLifecycleCard
          initialSnapshot={lifecycleSnapshot}
          targetLabel={jobTitle}
          isManager={false}
          fieldMode
          hasPendingDispatch={blockLifecycleActions}
          readOnly={readOnly}
        />
      ) : null}
    </FieldWorkPackSource>
  );

  return blockLifecycleActions ? (
    <>
      {dispatch}
      {lifecycle}
    </>
  ) : (
    <>
      {lifecycle}
      {dispatch}
    </>
  );
}
