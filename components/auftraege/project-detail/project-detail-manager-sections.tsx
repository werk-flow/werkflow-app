'use client';

import { useState } from 'react';

import { ApplyWorkTemplateCard } from '@/components/arbeitsvorlagen/apply-work-template-card';
import { OfficeMaterialsSection } from '@/components/inventar/office-materials-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { isTerminalWorkExecutionState, type WorkExecutionState } from '@/lib/work-lifecycle/types';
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
