'use client';

import { useMemo } from 'react';

import { useRouterRefresh } from '@/components/ui/refresh-button';
import type { ReadFailure } from '@/hooks/use-client-read';
import { useGroupRead } from '@/hooks/use-group-read';
import type { OrganizationDocument } from '@/lib/documents/types';
import type { InventoryLocation, InventoryPickerOption, JobMaterialLine } from '@/lib/inventory/types';
import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';
import type { WorkLeadPanel } from '@/lib/projects/work-lead-types';
import type { WorkArtifactSummary } from '@/lib/work-artifacts/types';
import type { OrgMemberOption } from '../shared/employee-multi-select';

/** The page's server reads that a region or a picker shows. Null: the read failed. */
export type JobServerReads = {
  instructionItems: JobInstructionItemWithDetails[] | null;
  initialArtifacts: WorkArtifactSummary[] | null;
  documents: OrganizationDocument[] | null;
  materialLines: JobMaterialLine[] | null;
  inventoryItems: InventoryPickerOption[] | null;
  inventoryLocations: InventoryLocation[] | null;
  members: OrgMemberOption[] | null;
  /** Admin and Büro on a standalone job: its „Projektleitung“; absent where the screen names none. */
  workLeadPanel?: WorkLeadPanel | 'failed' | undefined;
};

// Stable, so a picker without a first read keeps one identity across renders.
const NO_MEMBERS: OrgMemberOption[] = [];
const NO_ITEMS: InventoryPickerOption[] = [];
const NO_LOCATIONS: InventoryLocation[] = [];

/**
 * What the job's regions show of the page's reads: after a failed refresh the last read of the same
 * job, marked as outdated. A read that only fills a picker keeps its failure inside that picker.
 */
export function useJobReads(reads: JobServerReads, jobId: string) {
  const { workLeadPanel } = reads;
  const instructions = useGroupRead(reads.instructionItems, jobId);
  const artifacts = useGroupRead(reads.initialArtifacts, jobId);
  const documents = useGroupRead(reads.documents, jobId);
  const lines = useGroupRead(reads.materialLines, jobId);
  const items = useGroupRead(reads.inventoryItems, jobId);
  const locations = useGroupRead(reads.inventoryLocations, jobId);
  const members = useGroupRead(reads.members, jobId);
  const lead = useGroupRead(workLeadPanel === 'failed' ? null : (workLeadPanel ?? null), jobId);
  // Every failure retries through the one route refresh that reads them all again.
  const { refresh: retry, isPending: retrying } = useRouterRefresh();
  const failures = useMemo(() => {
    const failure = (message: string): ReadFailure => ({ message, retry, retrying });
    return {
      members: failure('Die Mitarbeiter konnten nicht geladen werden.'),
      catalog: failure('Material und Inventar konnten nicht geladen werden'),
      documents: failure('Dokumente und Bilder konnten nicht geladen werden'),
    };
  }, [retry, retrying]);
  return {
    instructions,
    artifacts,
    documents,
    documentsFailure: reads.documents ? null : failures.documents,
    lines,
    catalog: {
      items: items.shown ?? NO_ITEMS,
      locations: locations.shown ?? NO_LOCATIONS,
      failure: reads.inventoryItems && reads.inventoryLocations ? null : failures.catalog,
    },
    members: members.shown ?? NO_MEMBERS,
    membersFailure: reads.members ? null : failures.members,
    // Absent means the screen names no lead; that is no failed read.
    lead: workLeadPanel === undefined ? null : lead,
  };
}

export type JobReads = ReturnType<typeof useJobReads>;
