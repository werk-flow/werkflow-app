'use client';

import { useState } from 'react';

import { ApplyWorkTemplateCard } from '@/components/arbeitsvorlagen/apply-work-template-card';
import { JobMaterialsSection } from '@/components/inventar/job-materials-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { InventoryLocation, InventoryPickerOption, ProjectMaterialSummary } from '@/lib/inventory/types';
import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';
import { isTerminalWorkExecutionState, type WorkExecutionState } from '@/lib/work-lifecycle/types';
import { JobInstructionItemsCard } from '../instructions/job-instruction-items-card';
import { ProjectQualificationSection } from './project-qualification-section';

type ProjectDetailManagerSectionsProps = {
  projectId: string;
  executionState: WorkExecutionState;
  // Null: the server read failed, and the region shows the failure.
  instructionItems: JobInstructionItemWithDetails[] | null;
};
type ProjectMaterialsProps = Omit<ProjectDetailManagerSectionsProps, 'instructionItems'> & {
  materialSummary: ProjectMaterialSummary | null;
  inventoryItems: InventoryPickerOption[] | null;
  inventoryLocations: InventoryLocation[] | null;
};

/** The manager-only planning sections: instructions, template, qualifications. */
export function ProjectDetailManagerSections({
  projectId,
  executionState,
  instructionItems,
}: ProjectDetailManagerSectionsProps) {
  const [instructionRefreshSignal, setInstructionRefreshSignal] = useState(0);
  return (
    <>
      {instructionItems ? (
        <JobInstructionItemsCard
          projectId={projectId}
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

export function ProjectMaterials({
  projectId,
  executionState,
  materialSummary,
  inventoryItems,
  inventoryLocations,
}: ProjectMaterialsProps) {
  return (
    <>
      {materialSummary && inventoryItems && inventoryLocations ? (
        <JobMaterialsSection
          projectId={projectId}
          initialLines={materialSummary.directLines}
          inheritedJobGroups={materialSummary.jobGroups}
          totals={materialSummary.totals}
          inventoryItems={inventoryItems}
          locations={inventoryLocations}
          isAdminOrManager
          workCancelled={executionState === 'cancelled'}
        />
      ) : (
        <RegionLoadError title="Material und Inventar konnten nicht geladen werden" />
      )}
    </>
  );
}
