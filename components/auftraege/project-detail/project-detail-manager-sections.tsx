'use client';

import { useState } from 'react';

import { ApplyWorkTemplateCard } from '@/components/arbeitsvorlagen/apply-work-template-card';
import { JobMaterialsSection } from '@/components/inventar/job-materials-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { InventoryLocation, InventoryPickerOption, ProjectMaterialSummary } from '@/lib/inventory/types';
import type { Job, JobInstructionItemWithDetails, Project } from '@/lib/jobs/types';
import { resolveProjectHandoverExecutionState } from '@/lib/work-handover/project-state';
import { isTerminalWorkExecutionState } from '@/lib/work-lifecycle/types';
import { JobInstructionItemsCard } from '../instructions/job-instruction-items-card';
import { ProjectQualificationSection } from './project-qualification-section';

type ProjectDetailManagerSectionsProps = {
  liveProject: Project;
  liveJobs: Job[];
  // Null: the server read failed, and the region shows the failure.
  instructionItems: JobInstructionItemWithDetails[] | null;
  materialSummary: ProjectMaterialSummary | null;
  inventoryItems: InventoryPickerOption[] | null;
  inventoryLocations: InventoryLocation[] | null;
};

/** The manager-only planning sections: instructions, template, qualifications, materials. */
export function ProjectDetailManagerSections({
  liveProject,
  liveJobs,
  instructionItems,
  materialSummary,
  inventoryItems,
  inventoryLocations,
}: ProjectDetailManagerSectionsProps) {
  const [instructionRefreshSignal, setInstructionRefreshSignal] = useState(0);
  const executionState = resolveProjectHandoverExecutionState(
    liveProject.executionStateOverride,
    liveProject.statusOverride,
    liveJobs,
  );

  return (
    <>
      {instructionItems ? (
        <JobInstructionItemsCard
          projectId={liveProject.id}
          initialItems={instructionItems}
          isAdminOrManager
          currentUserActor={null}
          refreshSignal={instructionRefreshSignal}
        />
      ) : (
        <RegionLoadError title="Arbeitsschritte konnten nicht geladen werden" />
      )}
      {!isTerminalWorkExecutionState(executionState) && (
        <ApplyWorkTemplateCard
          targetType="project"
          targetId={liveProject.id}
          onApplied={() => setInstructionRefreshSignal((value) => value + 1)}
        />
      )}
      <ProjectQualificationSection projectId={liveProject.id} />
      {materialSummary && inventoryItems && inventoryLocations ? (
        <JobMaterialsSection
          projectId={liveProject.id}
          initialLines={materialSummary.directLines}
          inheritedJobGroups={materialSummary.jobGroups}
          totals={materialSummary.totals}
          inventoryItems={inventoryItems}
          locations={inventoryLocations}
          isAdminOrManager
          workCancelled={liveProject.executionStateOverride === 'cancelled'}
        />
      ) : (
        <RegionLoadError title="Material und Inventar konnten nicht geladen werden" />
      )}
    </>
  );
}
