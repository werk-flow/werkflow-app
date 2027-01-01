'use client';

import { useMemo } from 'react';

import type { ReadFailure } from '@/hooks/use-client-read';
import { useGroupReadWith, type useRouteRetry } from '@/hooks/use-group-read';
import type { OrganizationDocument } from '@/lib/documents/types';
import type { InventoryLocation, InventoryPickerOption, JobMaterialLine } from '@/lib/inventory/types';
import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';
import type { WorkLeadPanel } from '@/lib/projects/work-lead-types';
import type { WorkArtifactSummary } from '@/lib/work-artifacts/types';
import type { OrgMemberOption } from '../shared/employee-multi-select';
import { useJobGroupRead, useJobRouteRetry } from './job-route-retry';

/** The reads that only fill a picker. Null: the read failed. */
export type PickerServerReads = {
  documents: OrganizationDocument[] | null;
  inventoryItems: InventoryPickerOption[] | null;
  inventoryLocations: InventoryLocation[] | null;
  members: OrgMemberOption[] | null;
};

/** The page's server reads that a region or a picker shows. Null: the read failed. */
export type JobServerReads = PickerServerReads & {
  instructionItems: JobInstructionItemWithDetails[] | null;
  initialArtifacts: WorkArtifactSummary[] | null;
  materialLines: JobMaterialLine[] | null;
  /** Admin and Büro on a standalone job: its „Projektleitung“; absent where the screen names none. */
  workLeadPanel?: WorkLeadPanel | 'failed' | undefined;
};

/** The whole page shows its last read, so everything read with it is outdated too. */
export type PageRead = { pageStale?: boolean };

type RouteRetry = ReturnType<typeof useRouteRetry>;

// Stable, so a picker without a first read keeps one identity across renders.
const NO_MEMBERS: OrgMemberOption[] = [];
const NO_ITEMS: InventoryPickerOption[] = [];
const NO_LOCATIONS: InventoryLocation[] = [];

/** What the pickers of a job or a project offer: the last read of the same record, with its failure inside. */
export function usePickerReads(reads: PickerServerReads & PageRead, recordId: string, route: RouteRetry) {
  const documents = useGroupReadWith(route, reads.documents, recordId);
  const items = useGroupReadWith(route, reads.inventoryItems, recordId);
  const locations = useGroupReadWith(route, reads.inventoryLocations, recordId);
  const members = useGroupReadWith(route, reads.members, recordId);
  // Every failure retries through the one route refresh that reads them all again.
  const { refresh: retry, isPending: retrying } = route;
  const failures = useMemo(() => {
    const failure = (message: string): ReadFailure => ({ message, retry, retrying });
    return {
      members: failure('Die Mitarbeiter konnten nicht geladen werden.'),
      catalog: failure('Material und Inventar konnten nicht geladen werden'),
      documents: failure('Dokumente und Bilder konnten nicht geladen werden'),
    };
  }, [retry, retrying]);
  return {
    documents,
    documentsFailure: reads.documents ? null : failures.documents,
    // An open dialog of the files stands outside the inert region, so it holds its own write back.
    retryStaleFiles:
      reads.pageStale || documents.stale.stale
        ? async () => {
            await documents.stale.onRetry();
          }
        : undefined,
    catalog: {
      items: items.shown ?? NO_ITEMS,
      locations: locations.shown ?? NO_LOCATIONS,
      failure: reads.inventoryItems && reads.inventoryLocations ? null : failures.catalog,
    },
    members: members.shown ?? NO_MEMBERS,
    membersFailure: reads.members ? null : failures.members,
  };
}

/**
 * What the job's regions show of the page's reads: after a failed refresh the last read of the same
 * job, marked as outdated. A read that only fills a picker keeps its failure inside that picker.
 */
export function useJobReads(reads: JobServerReads & PageRead, jobId: string) {
  const { workLeadPanel } = reads;
  const instructions = useJobGroupRead(reads.instructionItems, jobId);
  const artifacts = useJobGroupRead(reads.initialArtifacts, jobId);
  const lines = useJobGroupRead(reads.materialLines, jobId);
  const lead = useJobGroupRead(workLeadPanel === 'failed' ? null : (workLeadPanel ?? null), jobId);
  return {
    ...usePickerReads(reads, jobId, useJobRouteRetry()),
    instructions,
    artifacts,
    lines,
    // Absent means the screen names no lead; that is no failed read.
    lead: workLeadPanel === undefined ? null : lead,
  };
}

export type JobReads = ReturnType<typeof useJobReads>;
