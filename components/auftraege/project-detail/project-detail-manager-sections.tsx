'use client';

import { useState, type ComponentProps } from 'react';

import { ApplyWorkTemplateCard } from '@/components/arbeitsvorlagen/apply-work-template-card';
import { OfficeMaterialsSection } from '@/components/inventar/office-materials-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { isTerminalWorkExecutionState, type WorkExecutionState } from '@/lib/work-lifecycle/types';
import { JobRelations } from '../job-detail/job-record-facts';
import { JobInstructionItemsCard } from '../instructions/job-instruction-items-card';
import { ProjectQualificationSection } from './project-qualification-section';
import type { useProjectReads } from './use-project-reads';

type ProjectSectionProps = {
  projectId: string;
  executionState: WorkExecutionState;
  reads: ReturnType<typeof useProjectReads>;
};

/** The manager-only planning sections: instructions, template, qualifications. */
export function ProjectDetailManagerSections({ projectId, executionState, reads }: ProjectSectionProps) {
  const [instructionRefreshSignal, setInstructionRefreshSignal] = useState(0);
  const { shown, stale } = reads.instructions;
  return (
    <>
      {shown ? (
        <StaleRegion {...stale}>
          <JobInstructionItemsCard
            projectId={projectId}
            initialItems={shown}
            isAdminOrManager
            currentUserActor={null}
            refreshSignal={instructionRefreshSignal}
          />
        </StaleRegion>
      ) : (
        <RegionLoadError title="Arbeitsschritte konnten nicht geladen werden" />
      )}
      {!isTerminalWorkExecutionState(executionState) && (
        <ApplyWorkTemplateCard
          targetType="project"
          targetId={projectId}
          onApplied={() => setInstructionRefreshSignal((value) => value + 1)}
        />
      )}
      <div id="qualifikationen" tabIndex={-1}>
        <ProjectQualificationSection projectId={projectId} />
      </div>
    </>
  );
}

/** Customer, contact and Einsatzort. The last two come with a read of their own, which can fail or grow old. */
export function ProjectRelations({
  failed,
  stale,
  ...relations
}: ComponentProps<typeof JobRelations> & {
  failed: boolean;
  stale: Pick<ComponentProps<typeof StaleRegion>, 'stale' | 'onRetry'>;
}) {
  return (
    <>
      {failed && <RegionLoadError title="Einsatzort und Kontakt konnten nicht geladen werden" />}
      <StaleRegion {...stale} className="space-y-6">
        <JobRelations {...relations} />
      </StaleRegion>
    </>
  );
}

export function ProjectMaterials({ projectId, executionState, reads }: ProjectSectionProps) {
  const { material, catalog } = reads;
  if (!material.shown) return <RegionLoadError title="Material und Inventar konnten nicht geladen werden" />;
  return (
    <StaleRegion {...material.stale}>
      <OfficeMaterialsSection
        projectId={projectId}
        initialLines={material.shown.directLines}
        inheritedJobGroups={material.shown.jobGroups}
        totals={material.shown.totals}
        inventoryItems={catalog.items}
        locations={catalog.locations}
        catalogFailure={catalog.failure}
        workCancelled={executionState === 'cancelled'}
      />
    </StaleRegion>
  );
}
