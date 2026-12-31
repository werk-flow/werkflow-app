'use client';

import type { ReactElement, ReactNode } from 'react';

import { RecordPage } from '@/components/shared/record-page';
import type { LedProjectOverview } from '@/lib/projects/work-lead-types';
import { FIELD_JOBS_BACK } from '@/lib/ui/nav-names';
import { WorkArtifactsSection } from '../artifacts/work-artifacts-section';
import { LedJobsSection } from './led-project-overview';

/**
 * The project page of a „Projektleitung“ who works on none of its jobs: the
 * project's own Arbeitsnachweise and every job they lead.
 */
export function LedProjectPage({
  overview,
  scopeSection,
  currentUserId,
}: {
  currentUserId: string;
  overview: LedProjectOverview;
  /** The server-rendered „Auftragsumfang“ without prices. */
  scopeSection: ReactNode;
}): ReactElement {
  return (
    <RecordPage
      variant="standard"
      back={FIELD_JOBS_BACK}
      number={overview.projectNumber ?? 'Projekt'}
      state={{
        kind: 'ready',
        title: overview.name,
        utility: 'Du bist die Projektleitung.',
        main: [
          { id: 'scope', region: <>{scopeSection}</> },
          {
            id: 'evidence',
            region: (
              <WorkArtifactsSection
                bare
                refreshOnLeadSignal
                targetType="project"
                targetId={overview.projectId}
                initialArtifacts={overview.projectArtifacts}
                isManager={false}
                currentUserId={currentUserId}
                documents={[]}
                readOnly
              />
            ),
          },
          { id: 'led', region: <LedJobsSection overview={overview} currentUserId={currentUserId} /> },
        ],
      }}
    />
  );
}
