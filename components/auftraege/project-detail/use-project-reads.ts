'use client';

import { useGroupReadWith, useRouteRetry } from '@/hooks/use-group-read';
import type { ProjectJobDocumentGroup } from '@/lib/documents/types';
import type { ProjectMaterialSummary } from '@/lib/inventory/types';
import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';
import type { WorkLeadPanel } from '@/lib/projects/work-lead-types';
import type { WorkArtifactSummary } from '@/lib/work-artifacts/types';
import { usePickerReads, type PageRead, type PickerServerReads } from '../job-detail/use-job-reads';

/** The page's server reads that a region or a picker shows. Null: the read failed. */
export type ProjectServerReads = PickerServerReads & {
  instructionItems: JobInstructionItemWithDetails[] | null;
  initialArtifacts: WorkArtifactSummary[] | null;
  /** The files of the project's jobs, from the same read as `documents`. */
  jobDocumentGroups: ProjectJobDocumentGroup[] | null;
  materialSummary: ProjectMaterialSummary | null;
  /** Admin and Büro: the project's „Projektleitung“; absent for everyone else. */
  workLeadPanel?: WorkLeadPanel | 'failed' | undefined;
};

/** The project's regions keep their last read like the job's (`useJobReads`). */
export function useProjectReads(reads: ProjectServerReads & PageRead, projectId: string) {
  const { workLeadPanel } = reads;
  const route = useRouteRetry();
  return {
    ...usePickerReads(reads, projectId, route),
    instructions: useGroupReadWith(route, reads.instructionItems, projectId),
    artifacts: useGroupReadWith(route, reads.initialArtifacts, projectId),
    documentGroups: useGroupReadWith(route, reads.jobDocumentGroups, projectId),
    material: useGroupReadWith(route, reads.materialSummary, projectId),
    lead: useGroupReadWith(route, workLeadPanel === 'failed' ? null : (workLeadPanel ?? null), projectId),
  };
}
