'use client';

import type { ReactElement } from 'react';

import { RegionLoadError } from '@/components/shared/region-load-error';
import { FieldWorkPackSource } from '@/components/auftraege/work-pack/field-work-pack-source';
import {
  JobDispatchCards,
  useJobDispatchCards,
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
  const view = useJobDispatchCards(jobId, initialDispatchCards, initialDispatchError);
  const dispatch = !view.waiting && <JobDispatchCards key={jobId} view={view} readOnly={readOnly} />;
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
          hasPendingDispatch={view.blocked}
          readOnly={readOnly}
        />
      ) : null}
    </FieldWorkPackSource>
  );

  return (
    <>
      {view.visitError && <RegionLoadError title={view.visitError} />}
      {view.blocked && dispatch}
      {lifecycle}
      {!view.blocked && dispatch}
    </>
  );
}
